import {
  chmodSync,
  mkdirSync,
  readFileSync,
  renameSync,
  rmdirSync,
  rmSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import { stat } from "node:fs/promises";
import path from "node:path";

import type { Variant } from "../domain/commands.ts";
import { PaccaError } from "../domain/problems.ts";
import { hasErrorCode } from "../utils/node-error.ts";

const GONE = ["ENOENT", "ENOTDIR"];

export const unlessGone = async <Value>(
  read: Promise<Value>,
  gone: readonly string[] = GONE
) => {
  try {
    return await read;
  } catch (error) {
    if (gone.some((code) => hasErrorCode(error, code))) {
      return null;
    }

    throw error;
  }
};

export const statOf = async (file: string) => await unlessGone(stat(file));

export const exists = async (file: string) => (await statOf(file)) !== null;

export const readTextUnlessGone = (file: string) => {
  try {
    return readFileSync(file, "utf-8");
  } catch (error) {
    if (hasErrorCode(error, "ENOENT")) {
      return null;
    }

    throw error;
  }
};

interface Change {
  readonly pid: number;
  readonly variant: Variant;
}

const cannot = (
  action: "remove" | "write",
  file: string,
  variant: Variant,
  cause: unknown
) =>
  new PaccaError([
    {
      action,
      cause,
      file,
      variant,
      code: "PACCA_CANNOT_WRITE",
      dir: path.dirname(file),
    },
  ]);

/**
 * Writes the file through a new file beside it and a rename, so that a reader
 * never sees half of it, and makes its directory first. With a mode, the new
 * file gets it before the rename. It is synchronous, so that no stop can come
 * between writing the new file and renaming it.
 */
export const replaceFile = (
  file: string,
  text: string,
  { mode, pid, variant }: Change & { readonly mode: number | null }
) => {
  const next = `${file}.new-${pid}`;
  let started = false;

  try {
    mkdirSync(path.dirname(file), { recursive: true });
    started = true;
    writeFileSync(next, text);

    if (mode !== null) {
      chmodSync(next, mode);
    }

    renameSync(next, file);
  } catch (error) {
    if (started) {
      rmSync(next, { force: true });
    }

    throw cannot("write", file, variant, error);
  }
};

/** Removes the file, and says whether there was one. */
export const removeFile = (file: string, variant: Variant) => {
  try {
    unlinkSync(file);

    return true;
  } catch (error) {
    if (hasErrorCode(error, "ENOENT")) {
      return false;
    }

    throw cannot("remove", file, variant, error);
  }
};

const NOT_EMPTY_OR_GONE = ["EEXIST", "ENOENT", "ENOTDIR", "ENOTEMPTY"];

/** Removes the directory when it is empty, and says whether it did. */
export const removeEmptyDir = (dir: string, variant: Variant) => {
  try {
    rmdirSync(dir);

    return true;
  } catch (error) {
    if (NOT_EMPTY_OR_GONE.some((code) => hasErrorCode(error, code))) {
      return false;
    }

    throw cannot("remove", dir, variant, error);
  }
};
