import { Buffer } from "node:buffer";
import { lstat, open, readFile, stat } from "node:fs/promises";
import { userInfo } from "node:os";
import path from "node:path";

import { isMarked, launcherEntry, MARKER_WITHIN } from "../domain/launcher.ts";
import type { Env } from "../domain/settings.ts";
import { userDirs } from "../utils/xdg.ts";
import { unlessGone } from "./files.ts";

export type LauncherState =
  | { readonly kind: "absent" }
  | { readonly kind: "foreign" }
  | { readonly entry: string | null; readonly kind: "paccas" };

const NEWLINE = 0x0a;

const UNREADABLE = ["EACCES", "ELOOP", "ENOENT", "ENOTDIR", "EPERM"];

/**
 * Where the launcher goes, `~/.local/bin/pacca`, and whether its directory is
 * one of PATH's absolute entries.
 */
export const launcherPlace = (env: Env) => {
  const dir = userDirs(env, () => userInfo().homedir).binHome;

  return {
    dir,
    file: path.join(dir, "pacca"),
    onPath: (env.PATH ?? "")
      .split(path.delimiter)
      .some((entry) => path.isAbsolute(entry) && path.resolve(entry) === dir),
  };
};

const readStart = async (file: string) => {
  const handle = await open(file);

  try {
    const buffer = Buffer.alloc(MARKER_WITHIN + 1);
    const { bytesRead } = await handle.read(buffer, 0, buffer.length, 0);

    return {
      lastLineEnds:
        bytesRead <= MARKER_WITHIN || buffer[MARKER_WITHIN] === NEWLINE,
      start: buffer
        .subarray(0, Math.min(bytesRead, MARKER_WITHIN))
        .toString("utf-8"),
    };
  } finally {
    await handle.close();
  }
};

/**
 * Whether the launcher is absent, pacca's, or someone else's, and for pacca's,
 * the entry file it runs. A file pacca cannot read is someone else's, because
 * nothing shows that it is pacca's.
 */
export const readLauncher = async (file: string) => {
  if ((await unlessGone(lstat(file))) === null) {
    return { kind: "absent" } satisfies LauncherState;
  }

  const found = await unlessGone(stat(file), UNREADABLE);

  const read =
    found?.isFile() === true
      ? await unlessGone(readStart(file), UNREADABLE)
      : null;

  if (read === null || !isMarked(read.start, read.lastLineEnds)) {
    return { kind: "foreign" } satisfies LauncherState;
  }

  return {
    entry: launcherEntry(await readFile(file, "utf-8")),
    kind: "paccas",
  } satisfies LauncherState;
};
