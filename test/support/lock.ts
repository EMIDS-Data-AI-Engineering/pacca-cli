import { spawnSync } from "node:child_process";
import { mkdirSync, utimesSync, writeFileSync } from "node:fs";
import path from "node:path";

import type { Sandbox } from "./helpers.ts";

export const lockOf = ({ cwd }: Sandbox) => path.join(cwd, ".pacca", "lock");

/** The pid of a child that has already exited, so no process holds it. */
export const deadPid = () => {
  const { pid } = spawnSync("/bin/sh", ["-c", "exit 0"]);

  if (pid === undefined) {
    throw new Error("sh did not start");
  }

  return pid;
};

/**
 * Leaves a lock in the sandbox's workspace as another run would: a directory
 * holding a `pid` file with `pidText`, or no `pid` file when it is null. With
 * `ageMs`, the directory's mtime is moved that far into the past.
 */
export const plantLock = (
  sandbox: Sandbox,
  pidText: string | null,
  { ageMs = 0 }: { readonly ageMs?: number } = {}
) => {
  const lock = lockOf(sandbox);

  mkdirSync(lock);

  if (pidText !== null) {
    writeFileSync(path.join(lock, "pid"), pidText);
  }

  if (ageMs > 0) {
    const past = new Date(Date.now() - ageMs);

    utimesSync(lock, past, past);
  }

  return lock;
};
