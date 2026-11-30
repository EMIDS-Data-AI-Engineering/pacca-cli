import path from "node:path";

import type { Branch } from "../domain/branch.ts";
import { parseCheckoutStatus } from "../domain/checkout-status.ts";
import type { Variant } from "../domain/commands.ts";
import { PaccaError } from "../domain/problems.ts";
import type { Problem } from "../domain/problems.ts";
import type { RepoName } from "../domain/repos.ts";
import { parseWorktreeList } from "../domain/worktree-list.ts";
import { exists } from "./files.ts";
import type { CallEnv, Runner } from "./run.ts";

export const createGit = (
  runner: Runner,
  { cwd, variant }: { readonly cwd: string; readonly variant: Variant }
) => {
  const git = async (
    repo: RepoName,
    dir: string,
    args: readonly string[],
    env: CallEnv = {}
  ) => {
    const { code, signal, stdout, tail } = await runner.run(
      "git",
      ["-C", dir, ...args],
      {
        cwd,
        variant,
        env: { ...env, GIT_CEILING_DIRECTORIES: path.dirname(dir) },
      }
    );

    if (code !== 0) {
      throw new PaccaError([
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
    }

    return stdout;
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
    if (problem.code === "PACCA_GIT_FAILED") {
      runner.showTail(problem.tail);
    }
  }
};
