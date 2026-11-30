import {
  lstat,
  mkdir,
  readlink,
  realpath,
  rename,
  rm,
  symlink,
} from "node:fs/promises";
import path from "node:path";

import { REPOS } from "../domain/repos.ts";
import type { RepoName } from "../domain/repos.ts";
import { statOf, unlessGone } from "./files.ts";

const checkoutsDir = (workspace: string) =>
  path.join(workspace, ".pacca", "checkouts");

export const linkFile = (workspace: string, repo: RepoName) =>
  path.join(checkoutsDir(workspace), repo);

const checkoutOf = async (link: string) => {
  const real = await unlessGone(realpath(link), ["ENOENT", "ENOTDIR", "ELOOP"]);

  if (real === null) {
    return null;
  }

  const stats = await statOf(real);

  return stats?.isDirectory() === true ? real : null;
};

export const readLink = async (workspace: string, repo: RepoName) => {
  const file = linkFile(workspace, repo);
  const stats = await unlessGone(lstat(file));

  if (stats?.isSymbolicLink() !== true) {
    return { repo, link: null, checkout: null };
  }

  return {
    repo,
    link: await readlink(file),
    checkout: await checkoutOf(file),
  };
};

export const readLinks = async (workspace: string) =>
  await Promise.all(REPOS.map(async (repo) => await readLink(workspace, repo)));

/**
 * What stands where a repository's link goes: nothing, a symlink and the
 * target it holds, or something else, which pacca never replaces.
 */
export const readLinkSlot = async (workspace: string, repo: RepoName) => {
  const file = linkFile(workspace, repo);
  const stats = await unlessGone(lstat(file));

  if (stats === null) {
    return { kind: "missing" } as const;
  }

  return stats.isSymbolicLink()
    ? ({ kind: "symlink", target: await readlink(file) } as const)
    : ({ kind: "other" } as const);
};

/**
 * Points a repository's link at `checkout`, a real path, and returns the
 * target it wrote. The target is relative to `.pacca/checkouts/` when the
 * checkout is inside the workspace, and absolute otherwise. A new symlink is
 * renamed over the link, so the link always holds the old target or the new
 * one. A link that already holds the target is left as it is.
 */
export const pointLink = async ({
  checkout,
  pid,
  previous,
  repo,
  workspace,
}: {
  readonly checkout: string;
  readonly pid: number;
  readonly previous: string | null;
  readonly repo: RepoName;
  readonly workspace: string;
}) => {
  const dir = checkoutsDir(workspace);

  await mkdir(dir, { recursive: true });

  const [realWorkspace, realDir] = await Promise.all([
    realpath(workspace),
    realpath(dir),
  ]);

  const target = checkout.startsWith(`${realWorkspace}${path.sep}`)
    ? path.relative(realDir, checkout)
    : checkout;

  if (target === previous) {
    return target;
  }

  const file = linkFile(workspace, repo);
  const next = `${file}.new-${pid}`;

  await rm(next, { force: true });
  await symlink(target, next);

  try {
    await rename(next, file);
  } catch (error) {
    await rm(next, { force: true });
    throw error;
  }

  return target;
};
