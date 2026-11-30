import { describe, expect, it, vi } from "vite-plus/test";

import { dockerCalls } from "../support/calls.ts";
import { startPacca } from "../support/helpers.ts";
import type { Env } from "../support/helpers.ts";
import {
  isRunning,
  napping,
  readState,
  STOPPING,
  WAITING,
} from "../support/naps.ts";
import { makeStack } from "../support/stack.ts";

const slow = (subcommand: string, more: Env = {}) => ({
  ...more,
  PACCA_TEST_DOCKER_SLOW: subcommand,
});

describe("a stop signal", () => {
  it.each([
    { signal: "SIGINT", status: 130 },
    { signal: "SIGTERM", status: 143 },
  ] as const)(
    "on $signal, says so, stops docker, waits for it, and exits $status without calling the stopped child a failure",
    async ({ signal, status }) => {
      const sandbox = makeStack();

      const { child, finished } = startPacca(["ps"], {
        sandbox,
        env: slow("ps"),
      });

      const pid = await napping(sandbox, "docker");

      child.kill(signal);

      const run = await finished;

      expect({
        ...run,
        running: isRunning(pid),
        signals: readState(sandbox, "docker", "signals"),
      }).toStrictEqual({
        status,
        running: false,
        signals: "TERM\n",
        stderr: STOPPING,
        stdout: "",
      });
    }
  );

  it("prints no JSON document for a run it stopped", async () => {
    const sandbox = makeStack();

    const { child, finished } = startPacca(["--json", "ps"], {
      sandbox,
      env: slow("ps"),
    });

    await napping(sandbox, "docker");
    child.kill("SIGINT");

    await expect(finished).resolves.toStrictEqual({
      status: 130,
      stderr: STOPPING,
      stdout: "",
    });
  });

  it("waits for a child that will not stop, and on a second signal kills it and exits at once", async () => {
    const sandbox = makeStack();

    const { child, finished } = startPacca(["ps"], {
      sandbox,
      env: slow("ps", { PACCA_TEST_DOCKER_IGNORE_TERM: "1" }),
    });

    const pid = await napping(sandbox, "docker");

    child.kill("SIGINT");

    await vi.waitFor(() => {
      expect(readState(sandbox, "docker", "signals")).toBe("TERM\n");
    }, WAITING);

    const waiting = {
      docker: isRunning(pid),
      pacca: child.exitCode === null && child.signalCode === null,
    };

    child.kill("SIGINT");

    const run = await finished;

    await vi.waitFor(() => {
      expect(isRunning(pid)).toBeFalsy();
    }, WAITING);

    expect({ ...run, waiting }).toStrictEqual({
      status: 130,
      stderr: STOPPING,
      stdout: "",
      waiting: { docker: true, pacca: true },
    });
  });

  it("starts no step after the first signal", async () => {
    const sandbox = makeStack();

    const { child, finished } = startPacca(["ps"], {
      sandbox,
      env: slow("config"),
    });

    await napping(sandbox, "docker");
    child.kill("SIGINT");

    const { status } = await finished;

    expect({
      status,
      subcommands: dockerCalls(sandbox).map(({ args }) => args[5]),
    }).toStrictEqual({ status: 130, subcommands: ["config"] });
  });
});

describe("a stop signal while the child owns the terminal", () => {
  it("leaves a Ctrl-C to the child, which gets it too, and exits with the child's status", async () => {
    const sandbox = makeStack();

    const { child, finished } = startPacca(
      ["logs", "--follow", "backend"],
      { sandbox, env: slow("logs") },
      { detached: true }
    );

    await napping(sandbox, "docker");

    if (child.pid === undefined) {
      throw new Error("pacca did not start");
    }

    process.kill(-child.pid, "SIGINT");

    const { status, stderr } = await finished;

    expect({
      status,
      stderr,
      signals: readState(sandbox, "docker", "signals"),
    }).toStrictEqual({ signals: "INT\n", status: 1, stderr: "" });
  });

  it("passes a SIGTERM sent to pacca alone on to the child, and exits with the child's status", async () => {
    const sandbox = makeStack();

    const { child, finished } = startPacca(["logs", "--follow", "backend"], {
      sandbox,
      env: slow("logs"),
    });

    await napping(sandbox, "docker");
    child.kill("SIGTERM");

    const { status, stderr } = await finished;

    expect({
      status,
      stderr,
      signals: readState(sandbox, "docker", "signals"),
    }).toStrictEqual({ signals: "TERM\n", status: 1, stderr: "" });
  });

  it("stops the child quietly with exit 141 when stdout's reader goes away", async () => {
    const sandbox = makeStack();

    const { child, finished } = startPacca(["logs", "--follow", "backend"], {
      sandbox,
      env: slow("logs"),
    });

    const pid = await napping(sandbox, "docker");

    child.stdout.destroy();

    const { status, stderr } = await finished;

    expect({
      status,
      stderr,
      running: isRunning(pid),
      signals: readState(sandbox, "docker", "signals"),
    }).toStrictEqual({
      running: false,
      signals: "TERM\n",
      status: 141,
      stderr: "",
    });
  });
});
