import { describe, expect, it } from "vite-plus/test";

import { isStale, judgeLock, STALE_AFTER_MS } from "./lock.ts";
import type { LockState } from "./lock.ts";

const ALIVE = new Set([41]);

const isAlive = (pid: number) => ALIVE.has(pid);

const directory = (pidText: string | null, ageMs = 0) =>
  ({ ageMs, pidText, kind: "directory" }) as const;

describe(judgeLock, () => {
  it("finds the lock free when nothing is there, and in the way when something other than a directory is", () => {
    expect([
      judgeLock({ kind: "none" }, isAlive),
      judgeLock({ kind: "not-directory" }, isAlive),
    ]).toStrictEqual([{ kind: "free" }, { kind: "not-directory" }]);
  });

  it("finds the lock held when its pid is alive, and dead when it is not", () => {
    expect([
      judgeLock(directory("41\n", STALE_AFTER_MS * 10), isAlive),
      judgeLock(directory("42\n"), isAlive),
    ]).toStrictEqual([
      { kind: "held", pid: 41 },
      { kind: "dead", pid: 42 },
    ]);
  });

  it.each([
    { name: "missing", pidText: null },
    { name: "empty", pidText: "" },
    { name: "not a pid", pidText: "4x1\n" },
    { name: "zero", pidText: "0\n" },
    { name: "past the safe integers", pidText: "99999999999999999999\n" },
  ])(
    "finds a lock whose pid file is $name starting for 10 seconds, then abandoned",
    ({ pidText }) => {
      expect([
        judgeLock(directory(pidText, STALE_AFTER_MS), isAlive),
        judgeLock(directory(pidText, STALE_AFTER_MS + 1), isAlive),
      ]).toStrictEqual([{ kind: "starting" }, { kind: "abandoned" }]);
    }
  );
});

describe(isStale, () => {
  it("counts only a dead or abandoned lock as stale", () => {
    const states: readonly LockState[] = [
      { kind: "free" },
      { kind: "not-directory" },
      { kind: "held", pid: 41 },
      { kind: "starting" },
      { kind: "dead", pid: 42 },
      { kind: "abandoned" },
    ];

    expect(states.map((state) => isStale(state))).toStrictEqual([
      false,
      false,
      false,
      false,
      true,
      true,
    ]);
  });
});
