import { mkdir, readdir, realpath, writeFile } from "node:fs/promises";
import path from "node:path";

import { PaccaError } from "../domain/problems.ts";
import type { MakeWorkspaceReason } from "../domain/problems.ts";
import { REPOS } from "../domain/repos.ts";
import { IGNORE_FILE, IGNORED, inTheWay } from "../domain/sync-outcome.ts";
import type { WorkspaceChoice, WorkspaceLookup } from "../domain/workspace.ts";
import { hasErrorCode } from "../utils/node-error.ts";
import { exists, statOf } from "./files.ts";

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

const cannotMake = (
  { dir, from }: WorkspaceChoice,
  reason: MakeWorkspaceReason,
  cause?: unknown
) =>
  new PaccaError([
    { cause, dir, from, reason, code: "PACCA_CANNOT_MAKE_WORKSPACE" },
  ]);

/**
 * Refuses a directory that is not a workspace yet and holds more than a first
 * sync that failed leaves behind. It changes nothing.
 */
export const refuseNewWorkspace = async (choice: WorkspaceChoice) => {
  if (choice.state !== "other") {
    return;
  }

  const stats = await statOf(choice.dir);

  if (stats?.isDirectory() !== true) {
    throw cannotMake(choice, { kind: "not-directory" });
  }

  const entries = await readdir(choice.dir, { withFileTypes: true });

  const blocking = inTheWay(
    entries.map((entry) => ({
      isDirectory: entry.isDirectory(),
      name: entry.name,
    }))
  );

  if (blocking.length > 0) {
    throw cannotMake(choice, { entries: blocking, kind: "occupied" });
  }
};

/** Makes the directory of a workspace that does not exist yet. */
export const makeWorkspaceDir = async (choice: WorkspaceChoice) => {
  try {
    await mkdir(choice.dir, { recursive: true });
  } catch (error) {
    throw cannotMake(choice, { kind: "failed" }, error);
  }
};

/**
 * Makes `.pacca/checkouts/`, and writes `.ignore` when the workspace has
 * none. An existing `.ignore` is left as it is.
 */
export const fillWorkspace = async (dir: string) => {
  await mkdir(path.join(dir, ".pacca", "checkouts"), { recursive: true });

  try {
    await writeFile(path.join(dir, IGNORE_FILE), IGNORED, { flag: "wx" });
  } catch (error) {
    if (!hasErrorCode(error, "EEXIST")) {
      throw error;
    }
  }
};
