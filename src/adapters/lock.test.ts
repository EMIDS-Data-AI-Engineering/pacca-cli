import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  utimesSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import { describe, expect, it, onTestFinished } from "vite-plus/test";

import { PaccaError } from "../domain/problems.ts";
import { aliveBy, readLock, takeLock } from "./lock.ts";

const OWN = 77;

const isAlive = (pid: number) => pid === 41 || pid === OWN;

const makeWorkspace = () => {
  const root = realpathSync(mkdtempSync(path.join(tmpdir(), "pacca-lock-")));

  onTestFinished(() => {
    chmodSync(root, 0o700);
    rmSync(root, { force: true, recursive: true });
  });

  return root;
};

const lockOf = (workspace: string) => path.join(workspace, ".pacca", "lock");

const pidIn = (workspace: string) =>
  readFileSync(path.join(lockOf(workspace), "pid"), "utf-8");

const plant = (
  workspace: string,
  { ageMs = 0, pidText = null }: { ageMs?: number; pidText?: string | null }
) => {
  const lock = lockOf(workspace);

  mkdirSync(lock, { recursive: true });

  if (pidText !== null) {
    writeFileSync(path.join(lock, "pid"), pidText);
  }

  const then = new Date(Date.now() - ageMs);

  utimesSync(lock, then, then);
};

const take = (workspace: string) =>
  takeLock({ isAlive, workspace, pid: OWN, variant: "up" });

const problemsOf = (workspace: string) => {
  try {
    take(workspace);
  } catch (error) {
    if (error instanceof PaccaError) {
      return error.problems;
    }

    throw error;
  }

  throw new Error("the lock was taken");
};

describe(takeLock, () => {
  it("takes a free lock, making .pacca, with its pid inside, and release removes it", () => {
    const workspace = makeWorkspace();
    const taken = take(workspace);
    const pid = pidIn(workspace);

    taken.release();

    expect({
      pid,
      cleared: taken.cleared,
      left: existsSync(lockOf(workspace)),
    }).toStrictEqual({
      cleared: null,
      left: false,
      pid: "77\n",
    });
  });

  it("refuses a lock whose pid is alive with exit 75's code, naming the pid, and leaves it alone", () => {
    const workspace = makeWorkspace();

    plant(workspace, { pidText: "41\n" });

    expect({
      problems: problemsOf(workspace),
      pid: pidIn(workspace),
    }).toStrictEqual({
      pid: "41\n",
      problems: [
        {
          code: "PACCA_LOCK_HELD",
          holder: 41,
          lock: lockOf(workspace),
          variant: "up",
        },
      ],
    });
  });

  it("refuses a lock with no pid while it is 10 seconds old or less, naming no pid", () => {
    const workspace = makeWorkspace();

    plant(workspace, { ageMs: 9000, pidText: "" });

    expect(problemsOf(workspace)).toStrictEqual([
      {
        code: "PACCA_LOCK_HELD",
        holder: null,
        lock: lockOf(workspace),
        variant: "up",
      },
    ]);
  });

  it.each([
    {
      cleared: { kind: "dead", pid: 42 },
      name: "a dead pid",
      planted: { pidText: "42\n" },
    },
    {
      cleared: { kind: "abandoned" },
      name: "no pid file, older than 10 seconds",
      planted: { ageMs: 11_000 },
    },
  ])("clears a lock left with $name and takes it", ({ cleared, planted }) => {
    const workspace = makeWorkspace();

    plant(workspace, planted);

    const taken = take(workspace);

    expect({ cleared: taken.cleared, pid: pidIn(workspace) }).toStrictEqual({
      cleared,
      pid: "77\n",
    });
  });

  it("refuses a file where the lock goes, and leaves the file alone", () => {
    const workspace = makeWorkspace();

    mkdirSync(path.join(workspace, ".pacca"));
    writeFileSync(lockOf(workspace), "mine");

    expect({
      file: readFileSync(lockOf(workspace), "utf-8"),
      problems: problemsOf(workspace),
    }).toStrictEqual({
      file: "mine",
      problems: [
        {
          code: "PACCA_LOCK_UNUSABLE",
          lock: lockOf(workspace),
          reason: "not-directory",
          variant: "up",
        },
      ],
    });
  });

  it("says why it cannot make the lock in a workspace it cannot write to", () => {
    const workspace = makeWorkspace();

    mkdirSync(path.join(workspace, ".pacca"));
    chmodSync(path.join(workspace, ".pacca"), 0o500);

    const [problem] = problemsOf(workspace);

    chmodSync(path.join(workspace, ".pacca"), 0o700);

    expect(problem).toMatchObject({
      cause: { code: "EACCES" },
      code: "PACCA_LOCK_UNUSABLE",
      reason: "cannot-make",
    });
  });

  it("refuses a stale lock that another run is clearing, and leaves both alone", () => {
    const workspace = makeWorkspace();
    const claim = path.join(workspace, ".pacca", "lock-clearing");

    plant(workspace, { pidText: "42\n" });
    mkdirSync(claim);

    const problems = problemsOf(workspace);

    expect({
      problems,
      claim: existsSync(claim),
      pid: pidIn(workspace),
    }).toStrictEqual({
      claim: true,
      pid: "42\n",
      problems: [
        {
          code: "PACCA_LOCK_HELD",
          holder: null,
          lock: lockOf(workspace),
          variant: "up",
        },
      ],
    });
  });

  it("looks again once it holds the claim, and refuses a lock another run took over since its first look", () => {
    const workspace = makeWorkspace();
    const looks: number[] = [];

    plant(workspace, { pidText: "42\n" });

    const tookOver = (pid: number) => {
      looks.push(pid);

      if (looks.length === 1) {
        writeFileSync(path.join(lockOf(workspace), "pid"), "41\n");

        return false;
      }

      return pid === 41;
    };

    expect(() =>
      takeLock({ workspace, isAlive: tookOver, pid: OWN, variant: "up" })
    ).toThrow(
      expect.objectContaining({
        problems: [
          {
            code: "PACCA_LOCK_HELD",
            holder: 41,
            lock: lockOf(workspace),
            variant: "up",
          },
        ],
      })
    );
  });

  it("clears a stale lock past a claim to clear it that is more than 10 seconds old", () => {
    const workspace = makeWorkspace();
    const claim = path.join(workspace, ".pacca", "lock-clearing");

    plant(workspace, { pidText: "42\n" });
    mkdirSync(claim);
    utimesSync(
      claim,
      new Date(Date.now() - 11_000),
      new Date(Date.now() - 11_000)
    );

    const taken = take(workspace);

    expect({
      claim: existsSync(claim),
      cleared: taken.cleared,
      pid: pidIn(workspace),
    }).toStrictEqual({
      claim: false,
      cleared: { kind: "dead", pid: 42 },
      pid: "77\n",
    });
  });

  it("releases only a lock that still holds its own pid, and once is enough", () => {
    const workspace = makeWorkspace();
    const taken = take(workspace);

    writeFileSync(path.join(lockOf(workspace), "pid"), "41\n");
    taken.release();

    const left = pidIn(workspace);

    rmSync(lockOf(workspace), { recursive: true });
    taken.release();

    expect(left).toBe("41\n");
  });
});

describe(readLock, () => {
  it("reads the lock's state and makes nothing", () => {
    const workspace = makeWorkspace();
    const before = readLock(workspace, isAlive);
    const made = existsSync(path.join(workspace, ".pacca"));

    plant(workspace, { pidText: "41\n" });

    expect({
      made,
      states: [before, readLock(workspace, isAlive)],
    }).toStrictEqual({
      made: false,
      states: [
        { lock: lockOf(workspace), state: { kind: "free" } },
        { lock: lockOf(workspace), state: { kind: "held", pid: 41 } },
      ],
    });
  });
});

const failingWith = (code: string) => () => {
  throw Object.assign(new Error(`kill failed with ${code}`), { code });
};

describe(aliveBy, () => {
  it("asks with signal 0, which only checks, and counts a pid alive when it answers", () => {
    const sent: unknown[] = [];

    const alive = aliveBy((pid, signal) => {
      sent.push([pid, signal]);
    })(41);

    expect({ alive, sent }).toStrictEqual({ alive: true, sent: [[41, 0]] });
  });

  it("counts a pid alive when it belongs to another user, and dead when no process has it", () => {
    expect([
      aliveBy(failingWith("EPERM"))(41),
      aliveBy(failingWith("ESRCH"))(41),
    ]).toStrictEqual([true, false]);
  });

  it("passes on any other failure", () => {
    expect(() => aliveBy(failingWith("EINVAL"))(41)).toThrow(
      "kill failed with EINVAL"
    );
  });
});
