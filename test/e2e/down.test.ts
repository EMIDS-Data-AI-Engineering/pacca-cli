import { existsSync, realpathSync, rmSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vite-plus/test";
import { z } from "zod";

import { dockerCalls } from "../support/calls.ts";
import {
  binWith,
  dockerLog,
  makeCheckouts,
  makeWorkspaceSandbox,
  pacca,
  problemText,
} from "../support/helpers.ts";
import type { Sandbox } from "../support/helpers.ts";
import { lockOf } from "../support/lock.ts";
import { composeFileOf, makeStack, startStack } from "../support/stack.ts";

const PROJECT = "pacca-control-plane";

const HEADER = "==> Stopping the stack\n";

const stopped = (project: string) =>
  `✓ removed the containers and networks of the project ${project}, and kept its volumes\n`;

const STOP_ELSEWHERE =
  "if the stack runs from another workspace, stop it with `pacca -C <workspace> down`";

const DAEMON_WORDS =
  "failed to connect to the docker API at unix:///var/run/docker.sock; check if the path is correct and if the daemon is running: dial unix /var/run/docker.sock: connect: no such file or directory";

const PsEnvelope = z.object({
  result: z.object({
    services: z.array(z.object({ up: z.boolean() })),
  }),
});

const upCount = (sandbox: Sandbox) =>
  PsEnvelope.parse(
    JSON.parse(pacca(["--json", "ps"], { sandbox }).stdout)
  ).result.services.filter(({ up }) => up).length;

const callsOf = (sandbox: Sandbox) =>
  dockerCalls(sandbox).map(({ args, overrides }) => ({ args, overrides }));

const stopCall = (sandbox: Sandbox, project = PROJECT) => ({
  args: ["compose", "-p", project, "-f", composeFileOf(sandbox), "down"],
  overrides: [],
});

describe("pacca down", () => {
  it("runs `docker compose down` with the compose file alone and no -v, even when a stopgap applies, says so, and lets go of the lock", () => {
    const sandbox = makeStack();

    const env = {
      PACCA_TEST_DOCKER_COMMANDS: "backend=uvicorn,main:app,--reload",
    };

    startStack(sandbox, env);

    const before = upCount(sandbox);

    rmSync(dockerLog(sandbox), { force: true });

    const run = pacca(["down"], { sandbox, env });

    expect({
      before,
      run,
      calls: callsOf(sandbox),
      locked: existsSync(lockOf(sandbox)),
      up: upCount(sandbox),
    }).toStrictEqual({
      before: 6,
      calls: [stopCall(sandbox)],
      locked: false,
      run: {
        status: 0,
        stderr: HEADER + stopped(PROJECT),
        stdout: "Stack is down\n",
      },
      up: 0,
    });
  });

  it("succeeds again when the stack is already down", () => {
    const sandbox = makeStack();

    pacca(["down"], { sandbox });

    expect(pacca(["down"], { sandbox })).toStrictEqual({
      status: 0,
      stderr: HEADER + stopped(PROJECT),
      stdout: "Stack is down\n",
    });
  });

  it("gives the project it stopped as JSON, and stops the project COMPOSE_PROJECT_NAME names", () => {
    const sandbox = makeStack();
    const env = { COMPOSE_PROJECT_NAME: "other" };
    const run = pacca(["--json", "down"], { sandbox, env });
    const envelope: unknown = JSON.parse(run.stdout);

    expect({
      envelope,
      calls: callsOf(sandbox),
      status: run.status,
    }).toStrictEqual({
      calls: [stopCall(sandbox, "other")],
      envelope: {
        command: "down",
        ok: true,
        result: { project: "other" },
        schemaVersion: 1,
      },
      status: 0,
    });
  });

  it("prints only the result line under --quiet", () => {
    const sandbox = makeStack();

    expect(pacca(["--quiet", "down"], { sandbox })).toStrictEqual({
      status: 0,
      stderr: "",
      stdout: "Stack is down\n",
    });
  });
});

describe("pacca down failures", () => {
  it("says there is nothing to stop, and calls no docker, when pacca-control-plane has no checkout", () => {
    const sandbox = makeWorkspaceSandbox();

    makeCheckouts(sandbox.cwd, ["pacca-cortex-api"]);

    const run = pacca(["down"], { sandbox });

    expect({ run, calls: callsOf(sandbox) }).toStrictEqual({
      calls: [],
      run: {
        status: 1,
        stderr:
          HEADER +
          problemText(
            "PACCA_NOTHING_TO_STOP",
            `there is nothing to stop in the workspace '${sandbox.cwd}': pacca-control-plane has no checkout, so there is no compose file to read`,
            STOP_ELSEWHERE
          ),
        stdout: "",
      },
    });
  });

  it("says there is nothing to stop, and how to bring the compose file back, when the checkout has none", () => {
    const sandbox = makeWorkspaceSandbox();

    makeCheckouts(sandbox.cwd, ["pacca-control-plane"]);

    const file = path.join(
      realpathSync(path.join(sandbox.cwd, "pacca-control-plane", "dev")),
      "docker-compose.yml"
    );

    expect(pacca(["down"], { sandbox })).toStrictEqual({
      status: 1,
      stderr:
        HEADER +
        problemText(
          "PACCA_NOTHING_TO_STOP",
          `there is nothing to stop in the workspace '${sandbox.cwd}': pacca-control-plane's checkout has no compose file '${file}'`,
          `link pacca-control-plane to a branch whose checkout has docker-compose.yml with \`pacca link pacca-control-plane <branch>\`, then run \`pacca down\` again. Or, ${STOP_ELSEWHERE}`
        ),
      stdout: "",
    });
  });

  it("gives the result as JSON with ok false when there is nothing to stop", () => {
    const sandbox = makeWorkspaceSandbox();

    makeCheckouts(sandbox.cwd, ["pacca-cortex-api"]);

    const run = pacca(["--json", "down"], { sandbox });
    const envelope: unknown = JSON.parse(run.stdout);

    expect({ envelope, status: run.status }).toStrictEqual({
      envelope: {
        command: "down",
        errors: [
          {
            code: "PACCA_NOTHING_TO_STOP",
            fix: STOP_ELSEWHERE,
            message: `there is nothing to stop in the workspace '${sandbox.cwd}': pacca-control-plane has no checkout, so there is no compose file to read`,
          },
        ],
        ok: false,
        schemaVersion: 1,
      },
      status: 1,
    });
  });

  it("exits 1 with PACCA_TOOL_MISSING when docker is not on PATH", () => {
    const sandbox = makeStack();

    expect(
      pacca(["down"], { sandbox, env: { PATH: binWith(sandbox, {}) } })
    ).toStrictEqual({
      status: 1,
      stderr:
        HEADER +
        problemText(
          "PACCA_TOOL_MISSING",
          "docker is not on PATH, and `pacca down` needs it",
          "install Docker Desktop or Docker Engine, then run `pacca down` again"
        ),
      stdout: "",
    });
  });

  it("exits 1 with PACCA_DOCKER_DAEMON_DOWN after compose's own words when docker's daemon does not answer", () => {
    const sandbox = makeStack();

    expect(
      pacca(["down"], { sandbox, env: { PACCA_TEST_DOCKER_DAEMON: "down" } })
    ).toStrictEqual({
      status: 1,
      stderr: `${HEADER}${DAEMON_WORDS}\n${problemText(
        "PACCA_DOCKER_DAEMON_DOWN",
        "docker's daemon does not answer `docker info`, and `pacca down` needs it",
        "start Docker Desktop or the docker daemon (`sudo service docker start`), or join the docker group, then run `pacca down` again"
      )}`,
      stdout: "",
    });
  });

  it("exits 1 with PACCA_TOOL_MISSING, naming the compose plugin, when docker has none", () => {
    const sandbox = makeStack();

    expect(
      pacca(["down"], {
        sandbox,
        env: { PACCA_TEST_DOCKER_COMPOSE: "missing" },
      })
    ).toStrictEqual({
      status: 1,
      stderr: `${HEADER}docker: unknown command: docker compose\n${problemText(
        "PACCA_TOOL_MISSING",
        "docker has no compose plugin of version 2 or later, and `pacca down` needs it",
        "install the Docker Compose plugin, then run `pacca down` again"
      )}`,
      stdout: "",
    });
  });
});
