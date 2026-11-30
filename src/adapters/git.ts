import path from "node:path";
import { setTimeout as sleep } from "node:timers/promises";

import type { Branch } from "../domain/branch.ts";
import {
  parseCheckoutStatus,
  parseLeftRight,
} from "../domain/checkout-status.ts";
import type { Variant } from "../domain/commands.ts";
import { cannotRetry } from "../domain/git-words.ts";
import { PaccaError } from "../domain/problems.ts";
import type { Problem } from "../domain/problems.ts";
import type { RepoName } from "../domain/repos.ts";
import { RETRY_DELAYS_MS } from "../domain/sync-outcome.ts";
import { parseWorktreeList } from "../domain/worktree-list.ts";
import { retry } from "../utils/retry.ts";
import { exists } from "./files.ts";
import type { CallEnv, Runner } from "./run.ts";

const GIT_VERSION = /^git version (?<version>\S+)/u;

/**
 * Where git is on PATH, and the version `git --version` reports, or null for
 * a version it did not report.
 */
export const readGitVersion = async (
  runner: Runner,
  { cwd, variant }: { readonly cwd: string; readonly variant: Variant }
) => {
  const found = await runner.find("git");

  if (found === null) {
    return { found, version: null };
  }

  const { code, stdout } = await runner.run("git", ["--version"], {
    cwd,
    variant,
  });

  const version = GIT_VERSION.exec(stdout)?.groups?.version;

  return {
    found,
    version: code === 0 && version !== undefined ? version : null,
  };
};

export interface Retrying {
  readonly args: readonly string[];
  readonly delayMs: number;
  readonly repo: RepoName;
  readonly tail: readonly string[];
}

export const createGit = (
  runner: Runner,
  {
    cwd,
    onRetry,
    variant,
  }: {
    readonly cwd: string;
    readonly onRetry?: (retrying: Retrying) => void;
    readonly variant: Variant;
  }
) => {
  const call = async (
    dir: string,
    args: readonly string[],
    env: CallEnv = {}
  ) =>
    await runner.run("git", ["-C", dir, ...args], {
      cwd,
      variant,
      env: { ...env, GIT_CEILING_DIRECTORIES: path.dirname(dir) },
    });

  const network = async (
    repo: RepoName,
    dir: string,
    args: readonly string[],
    answers: readonly number[] = [0]
  ) => {
    const tried = await retry(
      async () => {
        const ran = await call(dir, args);

        return ran.code !== null && answers.includes(ran.code)
          ? ({ ok: true, value: ran.code } as const)
          : ({ failure: ran, ok: false } as const);
      },
      {
        sleep,
        delaysMs: RETRY_DELAYS_MS,
        onRetry: ({ tail }, delayMs) => {
          onRetry?.({ args, delayMs, repo, tail });
        },
        shouldRetry: ({ tail }) => !cannotRetry(tail),
      }
    );

    if (!tried.ok) {
      const { code, signal, tail } = tried.failure;

      throw new PaccaError([
        {
          args,
          dir,
          repo,
          signal,
          tail,
          variant,
          code: "PACCA_GIT_NETWORK_FAILED",
          exit: code,
          tries: tried.tries,
        },
      ]);
    }

    return tried.value;
  };

  const failed = (
    repo: RepoName,
    dir: string,
    args: readonly string[],
    {
      code,
      signal,
      tail,
    }: {
      readonly code: number | null;
      readonly signal: string | null;
      readonly tail: readonly string[];
    }
  ) =>
    new PaccaError([
      {
        args,
        dir,
        repo,
        signal,
        tail,
        variant,
        code: "PACCA_GIT_FAILED",
        exit: code,
      },
    ]);

  const git = async (
    repo: RepoName,
    dir: string,
    args: readonly string[],
    env: CallEnv = {}
  ) => {
    const ran = await call(dir, args, env);

    if (ran.code !== 0) {
      throw failed(repo, dir, args, ran);
    }

    return ran.stdout;
  };

  return {
    addWorktree: async (
      repo: RepoName,
      dir: string,
      {
        at,
        branch,
        from,
      }: {
        readonly at: string;
        readonly branch: Branch;
        readonly from: "local" | "origin";
      }
    ) => {
      await git(
        repo,
        dir,
        from === "local"
          ? ["worktree", "add", "--quiet", at, branch]
          : [
              "worktree",
              "add",
              "--quiet",
              "--track",
              "-b",
              branch,
              at,
              `origin/${branch}`,
            ]
      );
    },
    clone: async (repo: RepoName, url: string, at: string) => {
      await network(repo, path.dirname(at), ["clone", "-q", "--", url, at]);
    },
    fastForward: async (repo: RepoName, dir: string, branch: Branch) => {
      await git(repo, dir, ["merge", "-q", "--ff-only", `origin/${branch}`]);
    },
    countsAgainstOrigin: async (repo: RepoName, dir: string, branch: Branch) =>
      parseLeftRight(
        await git(repo, dir, [
          "rev-list",
          "--left-right",
          "--count",
          `HEAD...refs/remotes/origin/${branch}`,
          "--",
        ])
      ),
    fetch: async (repo: RepoName, dir: string) => {
      await network(repo, dir, ["fetch", "-q", "--prune", "origin"]);
    },
    onOrigin: async (repo: RepoName, dir: string, branch: Branch) => {
      const code = await network(
        repo,
        dir,
        [
          "ls-remote",
          "--exit-code",
          "--heads",
          "origin",
          `refs/heads/${branch}`,
        ],
        [0, 2]
      );

      return code === 0;
    },
    switchTo: async (repo: RepoName, dir: string, branch: Branch) => {
      await git(repo, dir, ["switch", "-q", branch]);
    },
    switchTracking: async (repo: RepoName, dir: string, branch: Branch) => {
      await git(repo, dir, [
        "switch",
        "-q",
        "-c",
        branch,
        "--track",
        `origin/${branch}`,
      ]);
    },
    checkoutOf: async (repo: RepoName, dir: string) => {
      const { commit, ...status } = parseCheckoutStatus(
        await git(repo, dir, ["status", "--porcelain=v2", "--branch", "-z"], {
          GIT_OPTIONAL_LOCKS: "0",
        })
      );

      if (commit === null) {
        return { ...status, sha: null };
      }

      const short = await git(repo, dir, ["rev-parse", "--short", commit]);

      return { ...status, sha: short.trim() };
    },
    isIgnored: async (repo: RepoName, dir: string, name: string) => {
      const args = ["check-ignore", "-q", "--", name];
      const ran = await call(dir, args);

      if (ran.code === 0 || ran.code === 1) {
        return ran.code === 0;
      }

      throw failed(repo, dir, args, ran);
    },
    layoutOf: async (repo: RepoName, dir: string) => {
      if (!(await exists(path.join(dir, ".git")))) {
        return null;
      }

      const bare = await git(repo, dir, ["rev-parse", "--is-bare-repository"]);

      return bare.trim() === "true" ? ("bare" as const) : ("clone" as const);
    },
    refsOf: async (repo: RepoName, dir: string, branch: Branch) => {
      const local = `refs/heads/${branch}`;
      const origin = `refs/remotes/origin/${branch}`;

      const output = await git(repo, dir, [
        "for-each-ref",
        "--format=%(refname)",
        local,
        origin,
      ]);

      const listed = new Set(output.split("\n"));

      return { local: listed.has(local), origin: listed.has(origin) };
    },
    topLevelOf: async (repo: RepoName, dir: string) => {
      const output = await git(repo, dir, ["rev-parse", "--show-toplevel"]);

      return output.replace(/\n$/u, "");
    },
    worktreesOf: async (repo: RepoName, dir: string) =>
      parseWorktreeList(
        await git(repo, dir, ["worktree", "list", "--porcelain", "-z"])
      ),
  };
};

export type Git = ReturnType<typeof createGit>;

/**
 * Prints each failed git call's last lines again, under `--quiet`, for the
 * problems a command reports.
 */
export const showGitTails = (
  runner: Pick<Runner, "showTail">,
  problems: readonly Problem[]
) => {
  for (const problem of problems) {
    if (
      problem.code === "PACCA_GIT_FAILED" ||
      problem.code === "PACCA_GIT_NETWORK_FAILED"
    ) {
      runner.showTail(problem.tail);
    }
  }
};
