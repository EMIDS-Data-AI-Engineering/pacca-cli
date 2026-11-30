import { lstat, readlink, realpath } from "node:fs/promises";
import path from "node:path";

import { REPOS } from "../domain/repos.ts";
import type { RepoName } from "../domain/repos.ts";
import type { WorkspaceLookup } from "../domain/workspace.ts";
import { exists, statOf, unlessGone } from "./files.ts";

const holdsWorkspace = async (dir: string) => {
  const checkouts = await statOf(path.join(dir, ".pacca", "checkouts"));

  if (checkouts?.isDirectory() === true) {
    return true;
  }

  const clones = await Promise.all(
    REPOS.map(async (repo) => await exists(path.join(dir, repo, ".git")))
  );

  return clones.includes(true);
};

export const stateOf = async (dir: string) => {
  const stats = await statOf(dir);

  if (stats === null) {
    return "missing" as const;
  }

  return stats.isDirectory() && (await holdsWorkspace(dir))
    ? ("workspace" as const)
    : ("other" as const);
};

const ancestorsOf = (dir: string) => {
  const dirs = [dir];

  for (
    let parent = path.dirname(dir);
    parent !== dirs.at(-1);
    parent = path.dirname(parent)
  ) {
    dirs.push(parent);
  }

  return dirs;
};

const enclosingWorkspace = async (cwd: string) => {
  for (const dir of ancestorsOf(cwd)) {
    // oxlint-disable-next-line no-await-in-loop -- nearest first: the search stops at the first workspace it finds
    if ((await stateOf(dir)) === "workspace") {
      return dir;
    }
  }

  return null;
};

const choose = async (
  dir: string,
  from: "flag" | "saved" | "variable",
  cwd: string
) => {
  const resolved = path.resolve(cwd, dir);

  return { from, dir: resolved, state: await stateOf(resolved) };
};

export const chooseWorkspace = async ({
  cwd,
  flag,
  saved,
  variable,
}: {
  readonly cwd: string;
  readonly flag: string | null;
  readonly saved?: string | undefined;
  readonly variable?: string | undefined;
}) => {
  if (flag !== null) {
    return {
      chosen: await choose(flag, "flag", cwd),
      cwd,
    } satisfies WorkspaceLookup;
  }

  if (variable !== undefined && variable !== "") {
    return {
      chosen: await choose(variable, "variable", cwd),
      cwd,
    } satisfies WorkspaceLookup;
  }

  const enclosing = await enclosingWorkspace(cwd);

  if (enclosing !== null) {
    return {
      chosen: { dir: enclosing, from: "enclosing", state: "workspace" },
      cwd,
    } satisfies WorkspaceLookup;
  }

  return {
    chosen: saved === undefined ? null : await choose(saved, "saved", cwd),
    cwd,
  } satisfies WorkspaceLookup;
};

const checkoutOf = async (link: string) => {
  const real = await unlessGone(realpath(link), ["ENOENT", "ENOTDIR", "ELOOP"]);

  if (real === null) {
    return null;
  }

  const stats = await statOf(real);

  return stats?.isDirectory() === true ? real : null;
};

export const readLink = async (workspace: string, repo: RepoName) => {
  const file = path.join(workspace, ".pacca", "checkouts", repo);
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

export const workspaceFlag = async (
  workspace: string,
  { cwd, saved }: { readonly cwd: string; readonly saved: string | undefined }
) => {
  const { chosen } = await chooseWorkspace({ cwd, saved, flag: null });

  if (chosen?.state !== "workspace") {
    return workspace;
  }

  const [found, used] = await Promise.all([
    realpath(chosen.dir),
    realpath(workspace),
  ]);

  return found === used ? null : workspace;
};
