import { realpath } from "node:fs/promises";
import path from "node:path";

import type { RepoName } from "../domain/repos.ts";
import type { Checkout, RepoStatus, Worktree } from "../domain/results.ts";
import { unlessGone } from "./files.ts";
import type { Git } from "./git.ts";
import { readLink } from "./workspace.ts";

const realOf = async (dir: string) => await unlessGone(realpath(dir));

export const readRepoStatus = async (
  git: Git,
  workspace: string,
  repo: RepoName
) => {
  const repoDir = path.join(workspace, repo);
  const home = (await realOf(repoDir)) ?? repoDir;
  const { checkout, link } = await readLink(workspace, repo);
  const layout = await git.layoutOf(repo, repoDir);

  const checkoutAt = async (dir: string) => {
    const { ahead, behind, branch, sha, state } = await git.checkoutOf(
      repo,
      dir
    );

    return {
      dir: path.relative(home, dir),
      branch,
      sha,
      state,
      ahead,
      behind,
    } satisfies Checkout;
  };

  const current = checkout === null ? null : await checkoutAt(checkout);
  const listed = layout === null ? [] : await git.worktreesOf(repo, repoDir);
  const worktrees: Worktree[] = [];

  for (const worktree of listed) {
    if (worktree.kind === "checkout") {
      // oxlint-disable-next-line no-await-in-loop -- one repository's worktrees are read one at a time, so the pool of repositories also caps the git processes
      const real = await realOf(worktree.path);

      if (worktree.prunable || real === null) {
        worktrees.push({
          dir: path.relative(home, worktree.path),
          branch: worktree.branch,
          state: "gone",
        });
      } else if (real !== checkout) {
        // oxlint-disable-next-line no-await-in-loop -- one repository's worktrees are read one at a time, so the pool of repositories also caps the git processes
        worktrees.push(await checkoutAt(real));
      }
    }
  }

  return link === null
    ? ({
        repo,
        link,
        layout,
        running: null,
        others: worktrees,
      } satisfies RepoStatus)
    : ({
        repo,
        link,
        layout,
        running: current,
        others: worktrees,
      } satisfies RepoStatus);
};
