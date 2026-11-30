import { realpath } from "node:fs/promises";
import path from "node:path";

import { exists } from "../adapters/files.ts";
import { createGit, readGitVersion, showGitTails } from "../adapters/git.ts";
import type { Git, Retrying } from "../adapters/git.ts";
import { declaresPackages } from "../adapters/install-files.ts";
import { pointLink, readLinkSlot, linkFile } from "../adapters/links.ts";
import type { Runner } from "../adapters/run.ts";
import {
  fillWorkspace,
  makeWorkspaceDir,
  refuseNewWorkspace,
} from "../adapters/workspace.ts";
import { plural, shellCommand } from "../domain/format.ts";
import { gitWords } from "../domain/git-words.ts";
import { packagesNote } from "../domain/install-view.ts";
import { doneLine, noteLine, stepHeader } from "../domain/lines.ts";
import { planCheckout, worktreeName } from "../domain/link.ts";
import { PaccaError } from "../domain/problems.ts";
import type { Problem } from "../domain/problems.ts";
import { REPOS } from "../domain/repos.ts";
import type { RepoName } from "../domain/repos.ts";
import type { LeftRepo, SyncResult, SyncRow } from "../domain/results.ts";
import { DEFAULT_JOBS } from "../domain/settings.ts";
import type { Settings } from "../domain/settings.ts";
import type { Styles } from "../domain/styles.ts";
import {
  decideTarget,
  howOf,
  leftMessage,
  planUpdate,
} from "../domain/sync-outcome.ts";
import type { Target } from "../domain/sync-outcome.ts";
import { rowWidths, syncRowLine } from "../domain/sync-view.ts";
import type { WorkspaceLookup } from "../domain/workspace.ts";
import { shownPath } from "../utils/paths.ts";
import { mapInPool } from "../utils/pool.ts";

const VARIANT = "sync";

const STEPS = 2;

type Say = (line: (styles: Styles) => string) => void;

interface SyncInput {
  readonly beforeStep: () => Promise<void>;
  readonly pid: number;
  readonly repos: readonly RepoName[];
  readonly runner: Runner;
  readonly say: Say;
  readonly settings: Settings;
  readonly takeLock: () => void;
  readonly workspace: WorkspaceLookup;
}

interface Fetched {
  readonly dir: string;
  readonly previous: string | null;
  readonly repo: RepoName;
  readonly target: Target;
}

const fetchOne = async (
  {
    git,
    settings,
    workspace,
  }: {
    readonly git: Git;
    readonly settings: Settings;
    readonly workspace: string;
  },
  repo: RepoName
) => {
  const dir = path.join(workspace, repo);
  const slot = await readLinkSlot(workspace, repo);

  if (slot.kind === "other") {
    throw new PaccaError([
      {
        code: "PACCA_LINK_BLOCKED",
        link: linkFile(workspace, repo),
        variant: VARIANT,
      },
    ]);
  }

  if (!(await exists(path.join(dir, ".git")))) {
    if (await exists(dir)) {
      throw new PaccaError([
        {
          dir,
          repo,
          code: "PACCA_CLONE_UNUSABLE",
          reason: { kind: "not-repository" },
          variant: VARIANT,
        },
      ]);
    }

    await git.clone(
      repo,
      `https://github.com/${settings.githubOrg}/${repo}.git`,
      dir
    );
  }

  await git.fetch(repo, dir);

  const decision = await decideTarget(
    {
      branch: settings.branch,
      fallback: settings.fallback,
      pin: settings.use.get(repo) ?? null,
    },
    {
      hasLocal: async (branch) => {
        const refs = await git.refsOf(repo, dir, branch);

        return refs.local;
      },
      onOrigin: async (branch) => await git.onOrigin(repo, dir, branch),
    }
  );

  if ("missing" in decision) {
    throw new PaccaError([
      {
        ...decision.missing,
        repo,
        code: "PACCA_BRANCH_MISSING",
        variant: VARIANT,
      },
    ]);
  }

  return {
    dir,
    repo,
    previous: slot.kind === "symlink" ? slot.target : null,
    target: decision.target,
  } satisfies Fetched;
};

const findCheckout = async (
  { git, say }: { readonly git: Git; readonly say: Say },
  { dir, repo, target }: Fetched,
  cwd: string
) => {
  if ((await git.layoutOf(repo, dir)) === "clone") {
    return dir;
  }

  const listed = await git.worktreesOf(repo, dir);

  const worktrees = await Promise.all(
    listed
      .flatMap((worktree) => (worktree.kind === "checkout" ? [worktree] : []))
      .map(async ({ branch, locked, path: at, prunable }) => ({
        branch,
        locked,
        gone: prunable || !(await exists(at)),
        path: at,
      }))
  );

  const plan = planCheckout(target.branch, {
    worktrees,
    layout: "bare",
    refs: await git.refsOf(repo, dir, target.branch),
  });

  if (plan.kind === "use") {
    return plan.dir;
  }

  if (plan.kind === "none") {
    throw new PaccaError([
      plan.reason.kind === "worktree-gone"
        ? {
            dir,
            repo,
            branch: target.branch,
            code: "PACCA_NO_CHECKOUT",
            reason: plan.reason,
            variant: VARIANT,
          }
        : {
            dir,
            repo,
            code: "PACCA_CLONE_UNUSABLE",
            reason: { branch: target.branch, kind: "missing-branch" },
            variant: VARIANT,
          },
    ]);
  }

  const at = path.join(dir, worktreeName(target.branch));

  await git.addWorktree(repo, dir, {
    at,
    branch: target.branch,
    from: plan.from,
  });

  say((styles) =>
    doneLine(
      `${repo}  added a worktree for ${styles.magenta(target.branch)} at ${shownPath(at, cwd)}`,
      styles
    )
  );

  if (await declaresPackages(at)) {
    say((styles) => noteLine(packagesNote(repo), styles));
  }

  return at;
};

const syncOne = async (
  context: {
    readonly beforeStep: () => Promise<void>;
    readonly cwd: string;
    readonly git: Git;
    readonly pid: number;
    readonly say: Say;
    readonly workspace: string;
  },
  fetched: Fetched
) => {
  const { git, workspace } = context;
  const { previous, repo, target } = fetched;
  const found = await findCheckout(context, fetched, context.cwd);
  const checkout = await realpath(await git.topLevelOf(repo, found));

  await context.beforeStep();
  await pointLink({ checkout, previous, repo, workspace, pid: context.pid });

  const before = await git.checkoutOf(repo, checkout);

  const update = planUpdate(target, {
    dirty: before.state === "dirty",
    on: before.branch,
    refs: await git.refsOf(repo, checkout, target.branch),
  });

  const left = (
    cause: LeftRepo["cause"],
    {
      branch,
      sha,
    }: { readonly branch: string | null; readonly sha: string | null }
  ) => {
    const fields = { repo, cause, branch, target: target.branch };

    return {
      left: { ...fields, message: leftMessage(fields) },
      row: { repo, branch, sha, how: { kind: "left", cause } },
    } satisfies { left: LeftRepo; row: SyncRow };
  };

  switch (update) {
    case "leave": {
      return left("uncommitted", before);
    }

    case "no-origin-ref": {
      throw new PaccaError([
        {
          repo,
          code: "PACCA_CLONE_UNUSABLE",
          dir: fetched.dir,
          reason: { branch: target.branch, kind: "missing-branch" },
          variant: VARIANT,
        },
      ]);
    }

    case "fast-forward": {
      await git.switchTo(repo, checkout, target.branch);

      const { ahead, behind } = await git.countsAgainstOrigin(
        repo,
        checkout,
        target.branch
      );

      if (ahead > 0 && behind > 0) {
        return left("diverged", await git.checkoutOf(repo, checkout));
      }

      await git.fastForward(repo, checkout, target.branch);
      break;
    }

    case "track": {
      await git.switchTracking(repo, checkout, target.branch);
      break;
    }

    case "switch": {
      await git.switchTo(repo, checkout, target.branch);
      break;
    }

    case "keep": {
      break;
    }

    default: {
      return update satisfies never;
    }
  }

  const after = await git.checkoutOf(repo, checkout);

  return {
    left: null,
    row: {
      repo,
      branch: after.branch,
      sha: after.sha,
      how: howOf(target),
    } satisfies SyncRow,
  };
};

const retryNote =
  (say: Say, width: number) =>
  ({ args, delayMs, repo, tail }: Retrying) => {
    say((styles) =>
      noteLine(
        `${repo.padEnd(width)}  \`${shellCommand(["git", ...args])}\` failed, trying again in ${delayMs / 1000}s: ${gitWords(tail)}`,
        styles
      )
    );
  };

/**
 * Clones or updates each chosen repository and points its link at the
 * checkout of its target branch. Phase 1 reaches origin for every repository,
 * the first alone and the rest some at a time, and changes no checkout. When
 * the first cannot reach origin, the rest are not tried, so that a credential
 * prompt appears only once. When any repository fails phase 1, every failure
 * is reported and nothing else runs.
 * Phase 2 then works through the repositories one at a time in table order,
 * and hands each one's row to `row` as soon as it is done.
 */
export const syncRepos = async (
  input: SyncInput,
  row: (line: (styles: Styles) => string) => void
) => {
  const { chosen, cwd } = input.workspace;
  const { branch, fallback, jobs } = input.settings;

  if (chosen === null) {
    throw new Error("`pacca sync` ran with no workspace chosen");
  }

  await refuseNewWorkspace(chosen);

  input.say((styles) =>
    stepHeader(
      { count: STEPS, index: 1, title: "Checking prerequisites" },
      styles
    )
  );

  const { found, version } = await readGitVersion(input.runner, {
    cwd,
    variant: VARIANT,
  });

  if (found === null) {
    throw new PaccaError([
      { code: "PACCA_TOOL_MISSING", repos: [], tool: "git", variant: VARIANT },
    ]);
  }

  input.say((styles) =>
    doneLine(version === null ? "git" : `git ${version}`, styles)
  );

  input.say((styles) =>
    stepHeader(
      {
        count: STEPS,
        index: 2,
        title: `Syncing repositories into ${shownPath(chosen.dir, cwd)} (branch: ${branch}, fallback: ${fallback})`,
      },
      styles
    )
  );

  if (chosen.state !== "workspace") {
    await makeWorkspaceDir(chosen);
  }

  input.takeLock();
  await input.beforeStep();
  await fillWorkspace(chosen.dir);

  const repos = input.repos.length === 0 ? REPOS : input.repos;
  const width = Math.max(...repos.map((repo) => repo.length));

  const git = createGit(input.runner, {
    cwd: chosen.dir,
    onRetry: retryNote(input.say, width),
    variant: VARIANT,
  });

  const fetchRepo = async (repo: RepoName) => {
    try {
      return await fetchOne(
        { git, settings: input.settings, workspace: chosen.dir },
        repo
      );
    } catch (error) {
      if (error instanceof PaccaError) {
        return { problems: error.problems };
      }

      throw error;
    }
  };

  const [first, ...rest] = repos;
  const head = first === undefined ? [] : [await fetchRepo(first)];

  const unreachable = head.some(
    (outcome) =>
      "problems" in outcome &&
      outcome.problems.some(({ code }) => code === "PACCA_GIT_NETWORK_FAILED")
  );

  if (unreachable && rest.length > 0) {
    input.say((styles) =>
      noteLine(
        `did not try ${plural(rest.length, "more repository", "more repositories")}, because ${first} could not reach origin`,
        styles
      )
    );
  }

  const fetched = [
    ...head,
    ...(unreachable
      ? []
      : await mapInPool(rest, jobs ?? DEFAULT_JOBS.fetch, fetchRepo)),
  ];

  const failures = fetched.flatMap((outcome) =>
    "problems" in outcome ? outcome.problems : []
  );

  const ready = fetched.flatMap((outcome) =>
    "problems" in outcome ? [] : [outcome]
  );

  const rows: SyncRow[] = [];
  const left: LeftRepo[] = [];

  const outcome = (problems: readonly Problem[]) => ({
    problems,
    value: { repos: rows, left } satisfies SyncResult,
  });

  if (failures.length > 0) {
    showGitTails(input.runner, failures);

    return outcome(failures);
  }

  const widths = rowWidths(
    repos,
    ready.map(({ target }) => target.branch)
  );

  const context = {
    cwd,
    git,
    beforeStep: input.beforeStep,
    pid: input.pid,
    say: input.say,
    workspace: chosen.dir,
  };

  for (const each of ready) {
    try {
      // oxlint-disable-next-line no-await-in-loop -- phase 2 works on one repository at a time, in table order, and each row goes out as soon as it is done
      const done = await syncOne(context, each);

      rows.push(done.row);

      if (done.left !== null) {
        left.push(done.left);
      }

      row((styles) =>
        syncRowLine(done.row, { widths, defaultBranch: branch }, styles)
      );
    } catch (error) {
      if (!(error instanceof PaccaError)) {
        throw error;
      }

      showGitTails(input.runner, error.problems);

      return outcome(error.problems);
    }
  }

  return outcome([]);
};
