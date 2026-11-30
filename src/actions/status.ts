import { createGit, showGitTails } from "../adapters/git.ts";
import { readRepoStatus } from "../adapters/repo-status.ts";
import type { Runner } from "../adapters/run.ts";
import { workspaceFlag } from "../adapters/workspace.ts";
import type { Branch } from "../domain/branch.ts";
import type { Variant } from "../domain/commands.ts";
import { halfRunning } from "../domain/half-running.ts";
import { settled } from "../domain/problems.ts";
import { REPOS } from "../domain/repos.ts";
import type { RepoName } from "../domain/repos.ts";
import type { StatusResult } from "../domain/results.ts";
import { LOCAL_READS } from "../domain/settings.ts";
import { workspaceDir } from "../domain/workspace.ts";
import type { WorkspaceLookup } from "../domain/workspace.ts";
import { mapInPool } from "../utils/pool.ts";

interface StatusInput {
  readonly config: {
    readonly saved: { readonly workspace?: string | undefined };
  };
  readonly repos: readonly RepoName[];
  readonly runner: Runner;
  readonly settings: { readonly branch: Branch; readonly fallback: Branch };
  readonly workspace: WorkspaceLookup;
}

/**
 * Reads each repository's link, layout, and worktrees, some at a time, and
 * stops at the first repository git cannot read. Gives the repositories read
 * before it, in table order, and its problems.
 */
export const readRepos = async ({
  dir,
  repos,
  runner,
  variant,
}: {
  readonly dir: string;
  readonly repos: readonly RepoName[];
  readonly runner: Runner;
  readonly variant: Variant;
}) => {
  const git = createGit(runner, { variant, cwd: dir });

  const reads = await mapInPool(
    repos.length === 0 ? REPOS : repos,
    LOCAL_READS,
    async (repo) => await settled(readRepoStatus(git, dir, repo))
  );

  const stop = reads.findIndex((read) => "problems" in read);
  const failure = reads[stop];

  return {
    problems:
      failure !== undefined && "problems" in failure ? failure.problems : [],
    repos: (stop === -1 ? reads : reads.slice(0, stop)).flatMap((each) =>
      "value" in each ? [each.value] : []
    ),
  };
};

export const status = async ({
  config,
  repos,
  runner,
  settings,
  workspace,
}: StatusInput) => {
  const dir = workspaceDir(workspace);
  const found = await readRepos({ dir, repos, runner, variant: "status" });

  const read = {
    branch: settings.branch,
    fallback: settings.fallback,
    repos: found.repos,
    workspace: dir,
  };

  if (found.problems.length > 0) {
    showGitTails(runner, found.problems);

    return {
      problems: found.problems,
      value: { ...read, hints: [] } satisfies StatusResult,
    };
  }

  const flag = await workspaceFlag(dir, {
    cwd: workspace.cwd,
    saved: config.saved.workspace,
  });

  return {
    problems: [],
    value: {
      ...read,
      hints: halfRunning({ ...read, workspaceFlag: flag }),
    } satisfies StatusResult,
  };
};
