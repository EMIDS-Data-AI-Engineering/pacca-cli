import { mkdtempSync, renameSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";

import { readTextUnlessGone } from "./files.ts";

const OVERRIDE = "override.json";

const paccaDir = (workspace: string) => path.join(workspace, ".pacca");

/**
 * Keeps `.pacca/override.json`, the override a run that holds the lock passes
 * to compose. It writes the file only when its bytes change, through a new
 * file and a rename, and removes it when no override applies. Gives the
 * file's path, or null. It is synchronous, so that no stop can come between
 * writing the new file and renaming it.
 */
export const keepOverride = ({
  pid,
  text,
  workspace,
}: {
  readonly pid: number;
  readonly text: string | null;
  readonly workspace: string;
}) => {
  const file = path.join(paccaDir(workspace), OVERRIDE);

  if (text === null) {
    rmSync(file, { force: true });

    return null;
  }

  if (readTextUnlessGone(file) !== text) {
    const next = `${file}.new-${pid}`;

    writeFileSync(next, text);
    renameSync(next, file);
  }

  return file;
};

/**
 * Writes an override for a run that holds no lock, in a directory of its own
 * under `.pacca/`, so that it never touches the file a lock holder keeps.
 * `release` removes the directory. Both are synchronous, so that a caller
 * that hands `release` to the stopper straight away leaves no moment in
 * which a stop would leave the directory behind.
 */
export const writeOwnOverride = (workspace: string, text: string) => {
  const dir = mkdtempSync(path.join(paccaDir(workspace), "override-"));

  const release = () => {
    rmSync(dir, { force: true, recursive: true });
  };

  try {
    writeFileSync(path.join(dir, OVERRIDE), text);
  } catch (error) {
    release();
    throw error;
  }

  return { release, file: path.join(dir, OVERRIDE) };
};
