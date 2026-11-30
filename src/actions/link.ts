import { realpath } from "node:fs/promises";
import path from "node:path";

import { exists } from "../adapters/files.ts";
import { createGit, showGitTails } from "../adapters/git.ts";
import type { Git } from "../adapters/git.ts";
import { declaresPackages } from "../adapters/install-files.ts";
import { linkFile, pointLink, readLinkSlot } from "../adapters/links.ts";
import type { Runner } from "../adapters/run.ts";
import { workspaceFlag } from "../adapters/workspace.ts";
import type { Branch } from "../domain/branch.ts";
import { packagesNote } from "../domain/install-view.ts";
import { doneLine, noteLine, stepHeader } from "../domain/lines.ts";
import { planCheckout, worktreeName } from "../domain/link.ts";
import type { Found, LinkRequest } from "../domain/link.ts";
import { PaccaError } from "../domain/problems.ts";
import type { RepoName } from "../domain/repos.ts";
import type { LinkResult } from "../domain/results.ts";
import type { Styles } from "../domain/styles.ts";
import { workspaceDir } from "../domain/workspace.ts";
import type { WorkspaceLookup } from "../domain/workspace.ts";
import { shownPath } from "../utils/paths.ts";

const VARIANT = "link";

const findCheckouts = async (
  git: Git,
  repo: RepoName,
  dir: string,
  branch: Branch
) => {
  const layout = await git.layoutOf(repo, dir);

  if (layout === null) {
    return { layout } satisfies Found;
  }

  if (layout === "clone") {
    const { branch: on } = await git.checkoutOf(repo, dir);

    return { dir, layout, on } satisfies Found;
  }

  const listed = await git.worktreesOf(repo, dir);

  const worktrees = await Promise.all(
    listed
      .flatMap((worktree) => (worktree.kind === "checkout" ? [worktree] : []))
      .map(async ({ branch: on, locked, path: at, prunable }) => ({
        locked,
        branch: on,
        gone: prunable || !(await exists(at)),
        path: at,
      }))
  );

  return {
    layout,
    worktrees,
    refs: await git.refsOf(repo, dir, branch),
  } satisfies Found;
};

interface LinkInput {
  readonly beforeStep: () => Promise<void>;
  readonly config: {
    readonly saved: { readonly workspace?: string | undefined };
  };
  readonly pid: number;
  readonly repos: readonly RepoName[];
  readonly request: LinkRequest;
  readonly runner: Runner;
  readonly say: (line: (styles: Styles) => string) => void;
  readonly workspace: WorkspaceLookup;
}

const linkTo = async ({
  beforeStep,
  pid,
  repos: [repo],
  request: { branch },
  runner,
  say,
  workspace,
}: LinkInput) => {
  if (repo === undefined) {
    throw new Error("`pacca link` was given no repository");
  }

  say((styles) =>
    stepHeader(
      {
        count: 1,
        index: 1,
        title: `Pointing ${repo}'s link at ${styles.magenta(branch)}`,
      },
      styles
    )
  );

  const dir = workspaceDir(workspace);
  const repoDir = path.join(dir, repo);
  const git = createGit(runner, { cwd: dir, variant: VARIANT });
  const slot = await readLinkSlot(dir, repo);

  if (slot.kind === "other") {
    throw new PaccaError([
      {
        code: "PACCA_LINK_BLOCKED",
        link: linkFile(dir, repo),
        variant: VARIANT,
      },
    ]);
  }

  const plan = planCheckout(
    branch,
    await findCheckouts(git, repo, repoDir, branch)
  );

  if (plan.kind === "none") {
    throw new PaccaError([
      {
        branch,
        repo,
        code: "PACCA_NO_CHECKOUT",
        dir: repoDir,
        reason: plan.reason,
        variant: VARIANT,
      },
    ]);
  }

  const checkoutDir =
    plan.kind === "use" ? plan.dir : path.join(repoDir, worktreeName(branch));

  if (plan.kind === "add") {
    await git.addWorktree(repo, repoDir, {
      branch,
      at: checkoutDir,
      from: plan.from,
    });

    const tracking =
      plan.from === "origin"
        ? [`tracking origin/${branch} as of the last fetch`]
        : [];

    say((styles) =>
      doneLine(
        [
          `${repo}  added a worktree for ${styles.magenta(branch)} at ${shownPath(checkoutDir, workspace.cwd)}`,
          ...tracking,
        ].join(", "),
        styles
      )
    );

    if (await declaresPackages(checkoutDir)) {
      say((styles) => noteLine(packagesNote(repo), styles));
    }
  }

  const checkout = await realpath(await git.topLevelOf(repo, checkoutDir));
  const previous = slot.kind === "symlink" ? slot.target : null;

  await beforeStep();

  const target = await pointLink({
    checkout,
    pid,
    previous,
    repo,
    workspace: dir,
  });

  return {
    repo,
    branch,
    checkout,
    link: target,
    previousLink: previous,
  } satisfies LinkResult;
};

/**
 * Points one repository's link at the checkout of a branch, adding a worktree
 * when a bare layout has none on it. It never contacts origin, and changes
 * nothing inside a checkout.
 */
export const link = async (input: LinkInput) => {
  try {
    const value = await linkTo(input);
    const dir = workspaceDir(input.workspace);

    const flag = await workspaceFlag(dir, {
      cwd: input.workspace.cwd,
      saved: input.config.saved.workspace,
    });

    return {
      value,
      pacca: ["pacca", ...(flag === null ? [] : ["-C", flag])],
      problems: [],
    };
  } catch (error) {
    if (error instanceof PaccaError) {
      showGitTails(input.runner, error.problems);
    }

    throw error;
  }
};
