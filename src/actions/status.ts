import { createGit } from "../adapters/git.ts";
import { readRepoStatus } from "../adapters/repo-status.ts";
import type { Runner } from "../adapters/run.ts";
import { workspaceFlag } from "../adapters/workspace.ts";
import type { Branch } from "../domain/branch.ts";
import { halfRunning } from "../domain/half-running.ts";
import { PaccaError } from "../domain/problems.ts";
import { REPOS } from "../domain/repos.ts";
import type { RepoName } from "../domain/repos.ts";
import type { StatusResult } from "../domain/results.ts";
import { workspaceDir } from "../domain/workspace.ts";
import type { WorkspaceLookup } from "../domain/workspace.ts";
import { mapInPool } from "../utils/pool.ts";

const LOCAL_READS = 8;

const settled = async <Value>(read: Promise<Value>) => {
  try {
    return { value: await read } as const;
  } catch (error) {
    if (error instanceof PaccaError) {
      return { problems: error.problems } as const;
    }

    throw error;
  }
};

interface StatusInput {
  readonly config: {
    readonly saved: { readonly workspace?: string | undefined };
  };
  readonly repos: readonly RepoName[];
  readonly runner: Runner;
  readonly settings: { readonly branch: Branch; readonly fallback: Branch };
  readonly workspace: WorkspaceLookup;
}

export const status = async ({
  config,
  repos,
  runner,
  settings,
  workspace,
}: StatusInput) => {
  const dir = workspaceDir(workspace);
  const git = createGit(runner, { cwd: dir, variant: "status" });

  const reads = await mapInPool(
    repos.length === 0 ? REPOS : repos,
    LOCAL_READS,
    async (repo) => await settled(readRepoStatus(git, dir, repo))
  );

  const stop = reads.findIndex((read) => "problems" in read);
  const failure = reads[stop];

  const read = {
    branch: settings.branch,
    fallback: settings.fallback,
    repos: (stop === -1 ? reads : reads.slice(0, stop)).flatMap((each) =>
      "value" in each ? [each.value] : []
    ),
    workspace: dir,
  };

  if (failure !== undefined && "problems" in failure) {
    for (const problem of failure.problems) {
      if (problem.code === "PACCA_GIT_FAILED") {
        runner.showTail(problem.tail);
      }
    }

    return {
      problems: failure.problems,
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
