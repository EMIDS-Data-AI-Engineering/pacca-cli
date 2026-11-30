import { spawn } from "node:child_process";
import { once } from "node:events";
import { chmodSync, existsSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vite-plus/test";

import {
  makeWorkspaceSandbox,
  pacca,
  problemText,
} from "../support/helpers.ts";
import type { Sandbox } from "../support/helpers.ts";
import { deadPid, lockOf, plantLock } from "../support/lock.ts";
import { makeStack } from "../support/stack.ts";

const TAKE_LOCK = fileURLToPath(
  new URL("../fixture/programs/take-lock.ts", import.meta.url)
);

const RUNS = 8;

const takeAt = async (workspace: string, startAt: number) => {
  const child = spawn(
    process.execPath,
    [TAKE_LOCK, workspace, String(startAt), "1500"],
    { stdio: ["ignore", "pipe", "inherit"] }
  );

  const said: string[] = [];

  child.stdout.setEncoding("utf-8");
  child.stdout.on("data", (chunk: string) => {
    said.push(chunk);
  });

  await once(child, "close");

  return said.join("").trim();
};

describe("the workspace lock", () => {
  it.each([1, 2, 3])(
    "goes to exactly one of %i rounds of runs that find the same stale lock at once",
    async () => {
      const sandbox = makeWorkspaceSandbox();

      plantLock(sandbox, `${deadPid()}\n`);

      const startAt = Date.now() + 1000;

      const outcomes = await Promise.all(
        Array.from(
          { length: RUNS },
          async () => await takeAt(sandbox.cwd, startAt)
        )
      );

      expect(outcomes.toSorted()).toStrictEqual(
        [
          ...Array.from({ length: RUNS - 1 }, () => "refused PACCA_LOCK_HELD"),
          "took dead",
        ].toSorted()
      );
    }
  );
});

const AGAIN = "then run `pacca down` again";

const pidIn = (sandbox: Sandbox) =>
  readFileSync(path.join(lockOf(sandbox), "pid"), "utf-8");

const firstLine = (text: string) => text.split("\n")[0];

describe("a command that takes the workspace lock", () => {
  it("stops with exit 75 when a running pid holds the lock, naming the pid, and leaves the lock alone", () => {
    const sandbox = makeStack();
    const lock = plantLock(sandbox, `${process.pid}\n`);

    expect({
      ...pacca(["down"], { sandbox }),
      pid: pidIn(sandbox),
    }).toStrictEqual({
      pid: `${process.pid}\n`,
      status: 75,
      stderr: problemText(
        "PACCA_LOCK_HELD",
        `another pacca run, pid ${process.pid}, holds the workspace lock '${lock}'`,
        `wait for that run to finish, ${AGAIN}`
      ),
      stdout: "",
    });
  });

  it.each([
    { args: ["up"] },
    { args: ["up", "--sync"] },
    { args: ["sync"] },
    { args: ["link", "pacca-cortex-api", "main"] },
    { args: ["install"] },
    { args: ["migrate"] },
    { args: ["down"] },
  ])(
    "takes the lock for every command that changes the workspace: $args",
    ({ args }) => {
      const sandbox = makeStack();

      plantLock(sandbox, `${process.pid}\n`);

      expect(pacca(args, { sandbox }).status).toBe(75);
    }
  );

  it("answers a held lock in JSON with PACCA_LOCK_HELD and exit 75", () => {
    const sandbox = makeStack();
    const lock = plantLock(sandbox, `${process.pid}\n`);
    const { status, stdout } = pacca(["--json", "down"], { sandbox });
    const envelope: unknown = JSON.parse(stdout);

    expect({ envelope, status }).toStrictEqual({
      envelope: {
        schemaVersion: 1,
        command: "down",
        ok: false,
        errors: [
          {
            code: "PACCA_LOCK_HELD",
            message: `another pacca run, pid ${process.pid}, holds the workspace lock '${lock}'`,
            fix: `wait for that run to finish, ${AGAIN}`,
          },
        ],
      },
      status: 75,
    });
  });

  it("stops with exit 75 on a new lock with no pid yet, since its run may be about to write one", () => {
    const sandbox = makeStack();
    const lock = plantLock(sandbox, null);

    expect({
      ...pacca(["down"], { sandbox }),
      left: existsSync(lock),
    }).toStrictEqual({
      left: true,
      status: 75,
      stderr: problemText(
        "PACCA_LOCK_HELD",
        `another pacca run is taking the workspace lock '${lock}'`,
        `wait for that run to finish, ${AGAIN}`
      ),
      stdout: "",
    });
  });

  it.each([
    {
      name: "a pid that is no longer running left",
      note: (pid: string) =>
        `! cleared the workspace lock left by pid ${pid.trim()}, which is no longer running`,
      plant: (sandbox: Sandbox) => {
        const pid = `${deadPid()}\n`;

        plantLock(sandbox, pid);

        return pid;
      },
    },
    {
      name: "has no pid and is more than 10 seconds old",
      note: () =>
        "! cleared a workspace lock with no pid that was more than 10 seconds old",
      plant: (sandbox: Sandbox) => {
        plantLock(sandbox, null, { ageMs: 11_000 });

        return "";
      },
    },
  ])(
    "clears a lock that $name, with a note, and lets go of the lock when it ends",
    ({ note, plant }) => {
      const sandbox = makeStack();
      const pid = plant(sandbox);
      const { stderr } = pacca(["down"], { sandbox });

      expect({
        left: existsSync(lockOf(sandbox)),
        said: firstLine(stderr),
      }).toStrictEqual({ left: false, said: note(pid) });
    }
  );

  it("clears a stale lock with no note under --quiet", () => {
    const sandbox = makeStack();

    plantLock(sandbox, `${deadPid()}\n`);

    const { stderr } = pacca(["--quiet", "down"], { sandbox });

    expect({
      left: existsSync(lockOf(sandbox)),
      noted: stderr.includes("cleared"),
    }).toStrictEqual({ left: false, noted: false });
  });

  it("fails, naming it, when a file is where the lock goes, and leaves the file alone", () => {
    const sandbox = makeStack();
    const lock = lockOf(sandbox);

    writeFileSync(lock, "mine");

    expect({
      ...pacca(["down"], { sandbox }),
      file: readFileSync(lock, "utf-8"),
    }).toStrictEqual({
      file: "mine",
      status: 1,
      stderr: problemText(
        "PACCA_LOCK_UNUSABLE",
        `'${lock}' is not a directory, so it cannot be the workspace lock`,
        `move '${lock}' aside, ${AGAIN}`
      ),
      stdout: "",
    });
  });

  it("says why the lock failed when the workspace cannot be written to", () => {
    const sandbox = makeStack();
    const state = path.dirname(lockOf(sandbox));

    chmodSync(state, 0o500);

    const run = pacca(["down"], { sandbox });

    chmodSync(state, 0o700);

    expect(run).toStrictEqual({
      status: 1,
      stderr: `${problemText(
        "PACCA_LOCK_UNUSABLE",
        `pacca cannot make the workspace lock '${lockOf(sandbox)}'`,
        `fix what the cause below says, ${AGAIN}`
      )}caused by: Error: EACCES: permission denied, mkdir '${lockOf(sandbox)}'\n`,
      stdout: "",
    });
  });
});

describe("a command that only reads", () => {
  it.each([
    { args: ["status"] },
    { args: ["ps"] },
    { args: ["logs", "backend"] },
  ])(
    "runs as if there were no lock while another run holds it: $args",
    ({ args }) => {
      const sandbox = makeStack();
      const alone = pacca(args, { sandbox });

      plantLock(sandbox, `${process.pid}\n`);

      expect(pacca(args, { sandbox })).toStrictEqual(alone);
    }
  );
});
