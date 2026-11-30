import {
  lstatSync,
  mkdirSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import path from "node:path";

import type { Variant } from "../domain/commands.ts";
import { isStale, judgeLock, STALE_AFTER_MS } from "../domain/lock.ts";
import type { LockSight, LockState, StaleLock } from "../domain/lock.ts";
import { PaccaError } from "../domain/problems.ts";
import type { Problem } from "../domain/problems.ts";
import { hasErrorCode } from "../utils/node-error.ts";
import type { Host } from "./host.ts";

type IsAlive = (pid: number) => boolean;

export const aliveBy = (kill: Host["kill"]) => (pid: number) => {
  try {
    kill(pid, 0);

    return true;
  } catch (error) {
    if (hasErrorCode(error, "ESRCH")) {
      return false;
    }

    if (hasErrorCode(error, "EPERM")) {
      return true;
    }

    throw error;
  }
};

const statUnlessGone = (file: string) => {
  try {
    return lstatSync(file);
  } catch (error) {
    if (hasErrorCode(error, "ENOENT")) {
      return null;
    }

    throw error;
  }
};

const readUnlessGone = (file: string) => {
  try {
    return readFileSync(file, "utf-8");
  } catch (error) {
    if (hasErrorCode(error, "ENOENT")) {
      return null;
    }

    throw error;
  }
};

const lockDirOf = (workspace: string) => path.join(workspace, ".pacca", "lock");

const pidFileOf = (dir: string) => path.join(dir, "pid");

const look = (dir: string) => {
  const stats = statUnlessGone(dir);

  if (stats === null) {
    return { kind: "none" } satisfies LockSight;
  }

  if (!stats.isDirectory()) {
    return { kind: "not-directory" } satisfies LockSight;
  }

  return {
    ageMs: Date.now() - stats.mtimeMs,
    kind: "directory",
    pidText: readUnlessGone(pidFileOf(dir)),
  } satisfies LockSight;
};

export const readLock = (workspace: string, isAlive: IsAlive) => {
  const lock = lockDirOf(workspace);

  return { lock, state: judgeLock(look(lock), isAlive) };
};

const ATTEMPTS = 3;

export const takeLock = ({
  isAlive,
  pid,
  variant,
  workspace,
}: {
  readonly isAlive: IsAlive;
  readonly pid: number;
  readonly variant: Variant;
  readonly workspace: string;
}) => {
  const lock = lockDirOf(workspace);
  const pidFile = pidFileOf(lock);
  const clearing = path.join(path.dirname(lock), "lock-clearing");

  const unusable = (
    problem: Pick<Problem<"PACCA_LOCK_UNUSABLE">, "cause" | "reason">
  ) =>
    new PaccaError([
      { ...problem, lock, variant, code: "PACCA_LOCK_UNUSABLE" },
    ]);

  const cannotMake = (cause: unknown) =>
    unusable({ cause, reason: "cannot-make" });

  const refusal = (state: LockState) =>
    state.kind === "not-directory"
      ? unusable({ reason: state.kind })
      : new PaccaError([
          {
            lock,
            variant,
            code: "PACCA_LOCK_HELD",
            holder: state.kind === "held" ? state.pid : null,
          },
        ]);

  const makeDir = (dir: string) => {
    try {
      mkdirSync(dir);

      return true;
    } catch (error) {
      if (hasErrorCode(error, "EEXIST")) {
        return false;
      }

      throw cannotMake(error);
    }
  };

  const make = () => {
    if (!makeDir(lock)) {
      return false;
    }

    try {
      writeFileSync(pidFile, `${pid}\n`);
    } catch (error) {
      rmSync(lock, { force: true, recursive: true });
      throw cannotMake(error);
    }

    return true;
  };

  const takeOver = () => {
    const written = path.join(lock, `pid.${pid}`);

    try {
      writeFileSync(written, `${pid}\n`);
      renameSync(written, pidFile);
    } catch (error) {
      rmSync(written, { force: true });
      throw cannotMake(error);
    }
  };

  const owned = (cleared: StaleLock | null) => ({
    cleared,
    lock,
    release: () => {
      if (readUnlessGone(pidFile)?.trim() === String(pid)) {
        rmSync(lock, { force: true, recursive: true });
      }
    },
  });

  const claim = () => {
    if (makeDir(clearing)) {
      return true;
    }

    const stats = statUnlessGone(clearing);

    if (stats !== null && Date.now() - stats.mtimeMs <= STALE_AFTER_MS) {
      return false;
    }

    rmSync(clearing, { force: true, recursive: true });

    return makeDir(clearing);
  };

  const clear = () => {
    if (!claim()) {
      throw refusal({ kind: "starting" });
    }

    try {
      const state = judgeLock(look(lock), isAlive);

      if (state.kind === "free") {
        return make() ? owned(null) : null;
      }

      if (!isStale(state)) {
        throw refusal(state);
      }

      takeOver();

      return owned(state);
    } finally {
      rmSync(clearing, { force: true, recursive: true });
    }
  };

  makeDir(path.dirname(lock));

  for (let attempt = 1; attempt <= ATTEMPTS; attempt += 1) {
    if (make()) {
      return owned(null);
    }

    const state = judgeLock(look(lock), isAlive);

    if (state.kind !== "free") {
      if (!isStale(state)) {
        throw refusal(state);
      }

      const taken = clear();

      if (taken !== null) {
        return taken;
      }
    }
  }

  throw refusal(judgeLock(look(lock), isAlive));
};

export type Lock = ReturnType<typeof takeLock>;
