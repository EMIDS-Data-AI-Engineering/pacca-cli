import { existsSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vite-plus/test";
import * as z from "zod";

import { dockerCalls, gitCalls } from "../support/calls.ts";
import {
  GIT_VERSION,
  makeSandbox,
  makeWorkspaceSandbox,
  pacca,
  paccaInBackground,
  problemText,
  startPacca,
  toolsBin,
} from "../support/helpers.ts";
import type { Sandbox } from "../support/helpers.ts";
import { napping, readState, STOPPING } from "../support/naps.ts";
import { portsVariable, servePages, urlOf } from "../support/pages.ts";
import { REPO_NAMES } from "../support/repos.ts";
import {
  composeFileOf,
  makeMigratingStack,
  makeStack,
  makeSyncedStack,
} from "../support/stack.ts";
import { linkOf } from "../support/sync.ts";

const PROJECT = "pacca-control-plane";

const containing = (text: string) => {
  const matcher: unknown = expect.stringContaining(text);

  return matcher;
};

const matching = (pattern: RegExp) => {
  const matcher: unknown = expect.stringMatching(pattern);

  return matcher;
};

const holding = (items: readonly string[]) => {
  const matcher: unknown = expect.arrayContaining([...items]);

  return matcher;
};

const header = (index: number, title: string) => `==> [${index}/8] ${title}`;

const lines = (...texts: readonly string[]) =>
  texts.map((text) => `${text}\n`).join("");

const timed = (text: string) =>
  text
    .replaceAll(/ {2}\d+(?:\.\d)?s$/gmu, "  <time>")
    .replace(/^Stack is up \([^)]+\)$/mu, "Stack is up (<time>)");

const PREREQUISITES = [
  header(1, "Checking prerequisites"),
  "✓ docker 29.9.3, docker compose 5.7.1",
];

const CHECKOUTS = [
  header(2, "Using the checkouts as they are"),
  "✓ every repository has a checkout",
];

const COMPOSE_FILE = [
  header(3, "Checking the compose file"),
  "✓ read pacca-control-plane/dev/docker-compose.yml",
];

const KEY_MADE = [
  header(4, "Env files"),
  "✓ made the session key with pacca-control-plane/dev/scripts/local-session-key",
];

const RUNNER_IMAGE = [
  header(5, "Agent runner image"),
  "✓ built synapse-runner:ci from pacca-agent-runner/dev",
];

const IMAGES = [
  header(6, "Building the images"),
  " Image built",
  "✓ built every image",
];

const ALEMBIC_INFO =
  "INFO  [alembic.runtime.migration] Context impl PostgresqlImpl.";

const MIGRATED = [
  header(7, "Migrating the database"),
  "✓ started postgres, which has the schema synapse",
  ALEMBIC_INFO,
  "✓ migrated backend with `python migrate.py`  <time>",
  ALEMBIC_INFO,
  "✓ migrated synapse_backend with `alembic upgrade head`  <time>",
];

const STARTING = header(8, "Starting the stack");

const STARTED = "✓ started every service";

const NO_PAGE = "! the compose file publishes no page to ask";

const UNTIL_STARTING = [
  ...PREREQUISITES,
  ...CHECKOUTS,
  ...COMPOSE_FILE,
  ...KEY_MADE,
  ...RUNNER_IMAGE,
  ...IMAGES,
  ...MIGRATED,
  STARTING,
];

const COMMANDS = ["  Logs   pacca logs <service>", "  Stop   pacca down"];

const UP_NO_PAGES = lines("Stack is up (<time>)", "", ...COMMANDS);

const AGAIN = "then run `pacca up` again";

const RELOADING = {
  PACCA_TEST_DOCKER_COMMANDS: "backend=uvicorn,main:app,--reload",
};

const OVERRIDE = JSON.stringify({
  services: { backend: { command: ["uvicorn", "main:app"] } },
});

const STOPGAP_NOTES = [
  "! backend runs without --reload, because pacca-cortex-api's uvicorn refuses it (SYN-312)",
  "! the real fix is to drop --reload from backend's command in pacca-control-plane's docker-compose.yml",
];

const UP = ["up", "-d", "--wait"];

const MAIL_ENV = { PACCA_TEST_DOCKER_ENV_FILES: "mail=.env.mail" };

const MAIL_NOTE =
  "! pacca-control-plane/dev/.env.mail does not exist, and mail reads it. pacca does not make it";

const UpEnvelope = z.object({
  ok: z.boolean(),
  result: z.object({
    hints: z.array(z.unknown()),
    left: z.array(z.unknown()),
    missingEnvFiles: z.array(
      z.object({ file: z.string(), services: z.array(z.string()) })
    ),
    pages: z.array(
      z.object({ label: z.string(), service: z.string(), url: z.string() })
    ),
    stopgaps: z.array(
      z.object({
        because: z.string(),
        flag: z.string(),
        repo: z.string(),
        service: z.string(),
      })
    ),
    tookMs: z.number().int().nonnegative(),
  }),
});

const stackHead = (sandbox: Sandbox) => [
  "compose",
  "-p",
  PROJECT,
  "-f",
  composeFileOf(sandbox),
];

const stackCalls = (sandbox: Sandbox) => {
  const head = stackHead(sandbox);

  return dockerCalls(sandbox).flatMap(({ args, overrides }) =>
    head.every((word, index) => args[index] === word)
      ? [{ overrides, args: args.slice(head.length) }]
      : []
  );
};

const callArgs = (sandbox: Sandbox) =>
  stackCalls(sandbox).map(({ args }) => args);

const otherDockerCalls = (sandbox: Sandbox) => {
  const head = stackHead(sandbox);

  return dockerCalls(sandbox).flatMap(({ args }) =>
    head.every((word, index) => args[index] === word) ? [] : [args]
  );
};

const keptOverride = ({ cwd }: Sandbox) =>
  path.join(cwd, ".pacca", "override.json");

const runnerCheckout = ({ cwd }: Sandbox) =>
  path.join(cwd, "pacca-agent-runner", "dev");

describe("pacca up", () => {
  it("checks docker, builds the runner image and every image, migrates each schema in a container of its own, starts the stack, and gives each page's address once it answers", async () => {
    const sandbox = makeSyncedStack();
    const ports = await servePages();

    const run = await paccaInBackground(["up"], {
      sandbox,
      env: { PACCA_TEST_DOCKER_PORTS: portsVariable(ports) },
    });

    expect({
      ...run,
      stderr: timed(run.stderr),
      stdout: timed(run.stdout),
      calls: callArgs(sandbox),
      other: otherDockerCalls(sandbox)
        .map((args) => args.join(" "))
        .toSorted(),
    }).toStrictEqual({
      calls: [
        ["config", "--format", "json", "--no-env-resolution"],
        ["config", "--variables", "--format", "json", "--no-env-resolution"],
        ["build"],
        ["up", "-d", "--wait", "postgres"],
        holding(["exec", "postgres"]),
        holding(["run", "backend", "migrate.py"]),
        holding(["run", "synapse_backend", "alembic"]),
        UP,
      ],
      other: [
        `build -q -t synapse-runner:ci ${runnerCheckout(sandbox)}`,
        "compose version",
        "info",
        "version --format {{.Server.Version}}",
      ],
      status: 0,
      stderr: lines(...UNTIL_STARTING, STARTED, "✓ every page answers"),
      stdout: lines(
        "Stack is up (<time>)",
        "",
        `  Cortex UI    ${urlOf(ports, "frontend")}`,
        `  Synapse UI   ${urlOf(ports, "synapse")}`,
        `  Cortex API   ${urlOf(ports, "backend")}`,
        `  Synapse API  ${urlOf(ports, "synapse_backend")}`,
        `  Mail (dev)   ${urlOf(ports, "mail")}`,
        "",
        ...COMMANDS
      ),
    });
  });

  it("succeeds again with nothing changed, and makes no new session key", () => {
    const sandbox = makeSyncedStack();

    const first = pacca(["up"], { sandbox });
    const second = pacca(["up"], { sandbox });

    expect({
      first: first.status,
      second: { ...second, stdout: timed(second.stdout) },
    }).toStrictEqual({
      first: 0,
      second: {
        status: 0,
        stderr: containing(
          lines(
            header(4, "Env files"),
            "✓ every env file the compose config reads exists"
          )
        ),
        stdout: UP_NO_PAGES,
      },
    });
  });

  it("gives tookMs, pages, left, stopgaps, missingEnvFiles, and hints in --json", () => {
    const sandbox = makeSyncedStack();

    const run = pacca(["up", "--json"], {
      sandbox,
      env: { ...RELOADING, ...MAIL_ENV },
    });

    const envelope = UpEnvelope.parse(JSON.parse(run.stdout));

    expect({ status: run.status, envelope }).toStrictEqual({
      status: 0,
      envelope: {
        ok: true,
        result: {
          hints: [],
          left: [],
          missingEnvFiles: [
            {
              file: path.join(
                path.dirname(composeFileOf(sandbox)),
                ".env.mail"
              ),
              services: ["mail"],
            },
          ],
          pages: [],
          stopgaps: [
            {
              because: "pacca-cortex-api's uvicorn refuses it (SYN-312)",
              flag: "--reload",
              repo: "pacca-cortex-api",
              service: "backend",
            },
          ],
          tookMs: envelope.result.tookMs,
        },
      },
    });
  });

  it("starts cortex-api without --reload through .pacca/override.json, says so, and drops the override once the compose file no longer asks for the flag", () => {
    const sandbox = makeSyncedStack();

    const reloading = pacca(["up"], { sandbox, env: RELOADING });
    const kept = readFileSync(keptOverride(sandbox), "utf-8");
    const startedWith = stackCalls(sandbox).at(-1);
    const plain = pacca(["up"], { sandbox });

    expect({
      kept,
      startedWith,
      plain: plain.status,
      reloading: { ...reloading, stdout: timed(reloading.stdout) },
      left: existsSync(keptOverride(sandbox)),
      lastStart: stackCalls(sandbox).at(-1),
    }).toStrictEqual({
      kept: `${OVERRIDE}\n`,
      lastStart: { args: UP, overrides: [] },
      left: false,
      plain: 0,
      reloading: {
        status: 0,
        stderr: containing(lines(STARTING, ...STOPGAP_NOTES, STARTED)),
        stdout: UP_NO_PAGES,
      },
      startedWith: {
        args: ["-f", keptOverride(sandbox), ...UP],
        overrides: [OVERRIDE],
      },
    });
  });

  it("skips the runner image with a note under PACCA_SKIP_RUNNER_IMAGE=1, and calls no docker build", () => {
    const sandbox = makeSyncedStack();

    const run = pacca(["up"], {
      sandbox,
      env: { PACCA_SKIP_RUNNER_IMAGE: "1" },
    });

    expect({
      status: run.status,
      builds: otherDockerCalls(sandbox).filter(([name]) => name === "build"),
      stderr: run.stderr,
    }).toStrictEqual({
      builds: [],
      status: 0,
      stderr: containing(
        lines(
          header(5, "Agent runner image"),
          "! skipped the agent runner image, because PACCA_SKIP_RUNNER_IMAGE is 1",
          header(6, "Building the images")
        )
      ),
    });
  });

  it("names a page whose service the compose file lacks", () => {
    const sandbox = makeSyncedStack();

    const run = pacca(["up"], {
      sandbox,
      env: { PACCA_TEST_DOCKER_NO_MAIL: "1" },
    });

    expect(run).toStrictEqual({
      status: 0,
      stderr: containing(
        lines(
          STARTING,
          "! the compose file has no service mail, so nothing checks that Mail (dev) answers. Update the page table in pacca",
          STARTED
        )
      ),
      stdout: matching(/^Stack is up/u),
    });
  });

  it("names an env file nothing makes, and still comes up", () => {
    const sandbox = makeSyncedStack();

    const run = pacca(["up"], { sandbox, env: MAIL_ENV });

    expect(run).toStrictEqual({
      status: 0,
      stderr: containing(lines(...KEY_MADE, MAIL_NOTE)),
      stdout: matching(/^Stack is up/u),
    });
  });

  it("neither fetches nor switches without --sync, runs with no git on PATH, and says it left out the hints", () => {
    const sandbox = makeSyncedStack();

    const run = pacca(["up"], {
      sandbox,
      env: { PATH: toolsBin(sandbox, ["git"]) },
    });

    expect({
      ...run,
      git: gitCalls(sandbox),
      stderr: timed(run.stderr),
      stdout: timed(run.stdout),
    }).toStrictEqual({
      git: [],
      status: 0,
      stderr: lines(
        ...UNTIL_STARTING,
        STARTED,
        NO_PAGE,
        "! left out the half-running hints, because git is not on PATH"
      ),
      stdout: UP_NO_PAGES,
    });
  });

  it("still succeeds when a worktree it does not run cannot be read, and says why", () => {
    const sandbox = makeSyncedStack({ "pacca-cortex-ui": ["local"] });
    const local = path.join(sandbox.cwd, "pacca-cortex-ui", "local");

    const run = pacca(["up"], {
      sandbox,
      env: {
        PACCA_TEST_GIT_FAIL: "status",
        PACCA_TEST_GIT_FAIL_MATCH: local,
        PACCA_TEST_GIT_MESSAGE: "fatal: unable to read the index",
      },
    });

    expect({ ...run, stdout: timed(run.stdout) }).toStrictEqual({
      status: 0,
      stderr: matching(
        new RegExp(
          `fatal: unable to read the index\\n! left out the half-running hints, because \`git status [^\`]+\` failed for pacca-cortex-ui in '${local}': fatal: unable to read the index\\n$`,
          "u"
        )
      ),
      stdout: UP_NO_PAGES,
    });
  });

  it("ends with each repository a sync left alone, then the half-running hints", () => {
    const sandbox = makeSyncedStack({ "pacca-cortex-ui": ["local"] });
    const synapseUi = path.join(sandbox.cwd, "pacca-synapse-ui", "dev");

    writeFileSync(path.join(synapseUi, "README.md"), "changed\n");

    const run = pacca(["up", "--sync", "--use", "cortex-api=local"], {
      sandbox,
    });

    expect({
      ...run,
      stderr: run.stderr.split("\n").filter((line) => line.startsWith("==>")),
      stdout: timed(run.stdout),
    }).toStrictEqual({
      status: 0,
      stderr: [
        "==> [1/8] Checking prerequisites",
        `==> [2/8] Syncing repositories into . (branch: dev, fallback: main)`,
        "==> [3/8] Checking the compose file",
        "==> [4/8] Env files",
        "==> [5/8] Agent runner image",
        "==> [6/8] Building the images",
        "==> [7/8] Migrating the database",
        "==> [8/8] Starting the stack",
      ],
      stdout: lines(
        "Stack is up (<time>)",
        "",
        ...COMMANDS,
        "",
        "pacca-synapse-ui: has uncommitted changes, on 'dev' but not fast-forwarded",
        "",
        "  local has a worktree in pacca-cortex-api and pacca-cortex-ui,",
        "  but the stack runs it only in pacca-cortex-api. To run it in both:",
        "    pacca link pacca-cortex-ui local",
        "    pacca up"
      ),
    });
  });

  it("brings the stack up from nothing with --sync in a relative workspace, with the sync rows on stderr, and a second run changes nothing", () => {
    const sandbox = makeSandbox();
    const workspace = path.join(sandbox.cwd, "ws");

    const first = pacca(["-C", "ws", "up", "--sync"], { sandbox });
    const links = REPO_NAMES.map((repo) => linkOf(workspace, repo));
    const second = pacca(["-C", "ws", "up", "--sync"], { sandbox });

    const shown = lines(
      "Stack is up (<time>)",
      "",
      `  Logs   pacca -C ${workspace} logs <service>`,
      `  Stop   pacca -C ${workspace} down`
    );

    expect({
      links,
      first: { status: first.status, stdout: timed(first.stdout) },
      linksAfter: REPO_NAMES.map((repo) => linkOf(workspace, repo)),
      second: { status: second.status, stdout: timed(second.stdout) },
      start: first.stderr.split("\n").slice(0, 4),
    }).toStrictEqual({
      first: { status: 0, stdout: shown },
      links: REPO_NAMES.map((repo) => `../../${repo}`),
      linksAfter: REPO_NAMES.map((repo) => `../../${repo}`),
      second: { status: 0, stdout: shown },
      start: [
        header(1, "Checking prerequisites"),
        `✓ git ${GIT_VERSION}, docker 29.9.3, docker compose 5.7.1`,
        header(2, "Syncing repositories into ws (branch: dev, fallback: main)"),
        matching(/^✓ pacca-control-plane +dev {2}[0-9a-f]+$/u),
      ],
    });
  });

  it("tells a workspace where nothing was synced to run `pacca up --sync`, and calls no docker", () => {
    const sandbox = makeWorkspaceSandbox();

    const run = pacca(["up"], { sandbox });

    expect({ ...run, docker: dockerCalls(sandbox) }).toStrictEqual({
      docker: [],
      status: 1,
      stderr: problemText(
        "PACCA_NOT_SYNCED",
        `no repository in the workspace '${sandbox.cwd}' has a checkout, so it was never synced`,
        "run `pacca up --sync`"
      ),
      stdout: "",
    });
  });

  it("names the repositories without a checkout, and starts nothing", () => {
    const sandbox = makeStack(
      REPO_NAMES.filter(
        (repo) => repo !== "pacca-requirements" && repo !== "pacca-agent-runner"
      )
    );

    const run = pacca(["up"], { sandbox });

    expect({ ...run, docker: dockerCalls(sandbox) }).toStrictEqual({
      docker: [],
      status: 1,
      stderr: problemText(
        "PACCA_NOT_SYNCED",
        `pacca-requirements and pacca-agent-runner have no checkout in the workspace '${sandbox.cwd}'`,
        `run \`pacca sync pacca-requirements pacca-agent-runner\`, ${AGAIN}`
      ),
      stdout: "",
    });
  });

  it("stops a run whose compose file docker cannot read before any image is built", () => {
    const sandbox = makeMigratingStack();

    const run = pacca(["up"], {
      sandbox,
      env: { PACCA_TEST_DOCKER_FAIL: "config" },
    });

    expect({
      status: run.status,
      builds: otherDockerCalls(sandbox).filter(([name]) => name === "build"),
      calls: callArgs(sandbox),
    }).toStrictEqual({
      builds: [],
      calls: [["config", "--format", "json", "--no-env-resolution"]],
      status: 1,
    });
  });

  it("names the runner image build when it fails, and builds nothing else", () => {
    const sandbox = makeMigratingStack();

    const run = pacca(["up"], {
      sandbox,
      env: { PACCA_TEST_DOCKER_FAIL: "build" },
    });

    expect({
      ...run,
      last: callArgs(sandbox).at(-1),
    }).toStrictEqual({
      last: [
        "config",
        "--variables",
        "--format",
        "json",
        "--no-env-resolution",
      ],
      status: 1,
      stderr:
        lines(
          ...PREREQUISITES,
          ...CHECKOUTS,
          ...COMPOSE_FILE,
          ...KEY_MADE,
          header(5, "Agent runner image"),
          "ERROR: failed to build: failed to read dockerfile: open Dockerfile: no such file or directory"
        ) +
        problemText(
          "PACCA_IMAGE_BUILD_FAILED",
          `\`docker build -q -t synapse-runner:ci ${runnerCheckout(sandbox)}\` exited with status 1: ERROR: failed to build: failed to read dockerfile: open Dockerfile: no such file or directory`,
          `fix what the build printed above, ${AGAIN}`
        ),
      stdout: "",
    });
  });

  it("names `docker compose build` when it fails, and migrates nothing", () => {
    const sandbox = makeMigratingStack();

    const run = pacca(["up"], {
      sandbox,
      env: { PACCA_TEST_DOCKER_FAIL: "compose-build" },
    });

    expect({ ...run, last: callArgs(sandbox).at(-1) }).toStrictEqual({
      last: ["build"],
      status: 1,
      stderr: containing(
        problemText(
          "PACCA_IMAGE_BUILD_FAILED",
          '`docker compose build` exited with status 17: failed to solve: process "/bin/sh -c pip install -r requirements.txt" did not complete successfully: exit code: 1',
          `fix what the build printed above, ${AGAIN}`
        )
      ),
      stdout: "",
    });
  });

  it("stops at a failed migration before any service starts", () => {
    const sandbox = makeMigratingStack();

    const run = pacca(["up"], {
      sandbox,
      env: { PACCA_TEST_DOCKER_FAIL: "migration" },
    });

    expect({
      status: run.status,
      last: callArgs(sandbox).at(-1),
      starts: callArgs(sandbox).filter(
        (args) => args.join(" ") === UP.join(" ")
      ),
    }).toStrictEqual({
      last: holding(["run", "backend"]),
      starts: [],
      status: 1,
    });
  });

  it("names a service that does not come up, with why and the end of its log, and repeats the env-file notes", () => {
    const sandbox = makeMigratingStack();

    const mailEnv = path.join(
      path.dirname(composeFileOf(sandbox)),
      ".env.mail"
    );

    const run = pacca(["up", "--json"], {
      sandbox,
      env: { ...MAIL_ENV, PACCA_TEST_DOCKER_FAIL: "up" },
    });

    const envelope = z
      .object({
        errors: z.array(z.object({ code: z.string(), message: z.string() })),
        result: z.object({ missingEnvFiles: z.array(z.unknown()) }),
      })
      .parse(JSON.parse(run.stdout));

    expect({
      envelope,
      status: run.status,
      stderr: timed(run.stderr),
      last: callArgs(sandbox).slice(-3),
    }).toStrictEqual({
      envelope: {
        errors: [
          {
            code: "PACCA_SERVICE_NOT_UP",
            message: `the stack did not come up: backend keeps restarting (exit status 1). '${mailEnv}' does not exist, and mail reads it. pacca does not make it`,
          },
        ],
        result: { missingEnvFiles: [{ file: mailEnv, services: ["mail"] }] },
      },
      last: [
        UP,
        ["ps", "--all", "--format", "json"],
        ["logs", "--no-color", "--tail=12", "--no-log-prefix", "--", "backend"],
      ],
      status: 1,
      stderr:
        lines(
          ...UNTIL_STARTING.slice(0, 6),
          ...KEY_MADE,
          MAIL_NOTE,
          ...UNTIL_STARTING.slice(8),
          `dependency failed to start: container ${PROJECT}-backend-1 is unhealthy`,
          "the last lines of backend's log:",
          "backend started",
          "backend listening"
        ) +
        problemText(
          "PACCA_SERVICE_NOT_UP",
          `the stack did not come up: backend keeps restarting (exit status 1). '${mailEnv}' does not exist, and mail reads it. pacca does not make it`,
          `see why in the log above, or with \`pacca logs backend\`, make each missing env file named above that a service needs, ${AGAIN}`
        ),
    });
  });

  it("on SIGINT during the runner image build, stops docker, lets go of the lock, and exits 130", async () => {
    const sandbox = makeMigratingStack();

    const { child, finished } = startPacca(["up"], {
      sandbox,
      env: { PACCA_TEST_DOCKER_SLOW: "build" },
    });

    await napping(sandbox, "docker");
    child.kill("SIGINT");

    const run = await finished;

    expect({
      lock: existsSync(path.join(sandbox.cwd, ".pacca", "lock")),
      signals: readState(sandbox, "docker", "signals"),
      status: run.status,
      stderr: run.stderr.endsWith(STOPPING),
      last: otherDockerCalls(sandbox).at(-1)?.[0],
    }).toStrictEqual({
      last: "build",
      lock: false,
      signals: "TERM\n",
      status: 130,
      stderr: true,
    });
  });
});
