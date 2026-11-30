import { spawn } from "node:child_process";
import { once } from "node:events";
import { text } from "node:stream/consumers";

import { describe, expect, it } from "vite-plus/test";

import { dockerCalls } from "../support/calls.ts";
import {
  MAIN,
  pacca,
  problemText,
  processOptions,
} from "../support/helpers.ts";
import type { Sandbox } from "../support/helpers.ts";
import { composeFileOf, makeStack, startStack } from "../support/stack.ts";

const head = (sandbox: Sandbox) => [
  "compose",
  "-p",
  "pacca-control-plane",
  "-f",
  composeFileOf(sandbox),
];

const argsOf = (sandbox: Sandbox) =>
  dockerCalls(sandbox).map(({ args }) => args.slice(head(sandbox).length));

const CONFIG = ["config", "--format", "json", "--no-env-resolution"];

const logLines = (service: string) => [
  `${service}-1  | ${service} started`,
  `${service}-1  | ${service} listening`,
];

const runningStack = () => {
  const sandbox = makeStack();

  startStack(sandbox);

  return sandbox;
};

const oneService = (service: string) => [
  "logs",
  "--no-color",
  "--tail=100",
  "--no-log-prefix",
  "--",
  service,
];

const SERVICES_FIX =
  "name one of the compose file's services: backend, frontend, mail, postgres, synapse, and synapse_backend";

describe("pacca logs", () => {
  it("passes --tail and the service to one compose call, and prints compose's output as it is", () => {
    const sandbox = runningStack();

    expect({
      run: pacca(["logs", "backend", "--tail", "5"], { sandbox }),
      calls: argsOf(sandbox),
    }).toStrictEqual({
      calls: [CONFIG, ["logs", "--no-color", "--tail=5", "--", "backend"]],
      run: {
        status: 0,
        stderr: "",
        stdout: `${logLines("backend").join("\n")}\n`,
      },
    });
  });

  it("takes a repository's name as the service built from it, and passes --since and --follow", () => {
    const sandbox = runningStack();

    expect({
      run: pacca(
        ["logs", "cortex-api", "frontend", "--since", "10m", "--follow"],
        { sandbox }
      ),
      calls: argsOf(sandbox),
    }).toStrictEqual({
      calls: [
        CONFIG,
        [
          "logs",
          "--no-color",
          "--tail=100",
          "--since=10m",
          "--follow",
          "--",
          "backend",
          "frontend",
        ],
      ],
      run: {
        status: 0,
        stderr: "",
        stdout: `${[...logLines("backend"), ...logLines("frontend")].join("\n")}\n`,
      },
    });
  });

  it("gives each service its own lines in --json, with no prefix, from one call per service", () => {
    const sandbox = runningStack();

    const { status, stderr, stdout } = pacca(
      ["--json", "logs", "backend", "frontend"],
      { sandbox }
    );

    const envelope: unknown = JSON.parse(stdout);

    expect({ envelope, status, stderr, calls: argsOf(sandbox) }).toStrictEqual({
      calls: [CONFIG, oneService("backend"), oneService("frontend")],
      envelope: {
        command: "logs",
        ok: true,
        result: {
          services: [
            {
              lines: ["backend started", "backend listening"],
              service: "backend",
            },
            {
              lines: ["frontend started", "frontend listening"],
              service: "frontend",
            },
          ],
        },
        schemaVersion: 1,
      },
      status: 0,
      stderr: "",
    });
  });

  it("exits 2 for each name it cannot resolve, lists the services, and asks compose for no log", () => {
    const sandbox = runningStack();

    expect({
      run: pacca(["logs", "backnd", "backend", "infrastructure"], { sandbox }),
      calls: argsOf(sandbox),
    }).toStrictEqual({
      calls: [CONFIG],
      run: {
        status: 2,
        stderr: [
          problemText(
            "PACCA_UNKNOWN_SERVICE",
            "unknown service 'backnd'",
            SERVICES_FIX
          ),
          problemText(
            "PACCA_UNKNOWN_SERVICE",
            "no service in the compose file builds from pacca-infrastructure",
            SERVICES_FIX
          ),
        ].join(""),
        stdout: "",
      },
    });
  });

  it("exits 1 with PACCA_DOCKER_DAEMON_DOWN when the log call finds no daemon", () => {
    const sandbox = runningStack();

    expect(
      pacca(["logs", "backend"], {
        sandbox,
        env: { PACCA_TEST_DOCKER_DAEMON: "down" },
      })
    ).toStrictEqual({
      status: 1,
      stderr: `failed to connect to the docker API at unix:///var/run/docker.sock; check if the path is correct and if the daemon is running: dial unix /var/run/docker.sock: connect: no such file or directory\n${problemText(
        "PACCA_DOCKER_DAEMON_DOWN",
        "docker's daemon does not answer `docker info`, and `pacca logs` needs it",
        "start Docker Desktop or the docker daemon (`sudo service docker start`), or join the docker group, then run `pacca logs` again"
      )}`,
      stdout: "",
    });
  });

  it("stops quietly with exit 141 when stdout's reader goes away", async () => {
    const sandbox = runningStack();

    const child = spawn(process.execPath, [MAIN, "logs", "backend"], {
      ...processOptions({ sandbox }),
      stdio: ["ignore", "pipe", "pipe"],
    });

    child.stdout.destroy();

    const [stderr] = await Promise.all([
      text(child.stderr),
      once(child, "close"),
    ]);

    expect({ stderr, status: child.exitCode }).toStrictEqual({
      status: 141,
      stderr: "",
    });
  });
});
