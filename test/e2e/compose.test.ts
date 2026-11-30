import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  statSync,
  utimesSync,
  writeFileSync,
} from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vite-plus/test";

import { dockerCalls } from "../support/calls.ts";
import { pacca, problemText, startPacca } from "../support/helpers.ts";
import type { Sandbox } from "../support/helpers.ts";
import { lockOf, plantLock } from "../support/lock.ts";
import { napping, readState } from "../support/naps.ts";
import { composeFileOf, makeStack } from "../support/stack.ts";

const head = (sandbox: Sandbox) => [
  "compose",
  "-p",
  "pacca-control-plane",
  "-f",
  composeFileOf(sandbox),
];

const CONFIG = ["config", "--format", "json", "--no-env-resolution"];

const RELOADING = {
  PACCA_TEST_DOCKER_COMMANDS: "backend=uvicorn,main:app,--reload",
};

const OVERRIDE = JSON.stringify({
  services: { backend: { command: ["uvicorn", "main:app"] } },
});

const NOTES = [
  "! backend runs without --reload, because pacca-cortex-api's uvicorn refuses it (SYN-312)",
  "! the real fix is to drop --reload from backend's command in pacca-control-plane's docker-compose.yml",
  "",
].join("\n");

const DAEMON_WORDS =
  "failed to connect to the docker API at unix:///var/run/docker.sock; check if the path is correct and if the daemon is running: dial unix /var/run/docker.sock: connect: no such file or directory";

const USAGE_FIX = "run `pacca compose --help` to see how to use it";

const callsAfterConfig = (sandbox: Sandbox) => {
  const [read, ...rest] = dockerCalls(sandbox);

  expect(read?.args).toStrictEqual([...head(sandbox), ...CONFIG]);

  return rest.map(({ args, overrides }) => ({
    overrides,
    args: args[0] === "compose" ? args.slice(head(sandbox).length) : args,
  }));
};

const paccaDir = ({ cwd }: Sandbox) => path.join(cwd, ".pacca");

const keptOverride = (sandbox: Sandbox) =>
  path.join(paccaDir(sandbox), "override.json");

const overridesLeft = (sandbox: Sandbox) =>
  readdirSync(paccaDir(sandbox)).filter((name) => name.startsWith("override"));

describe("pacca compose", () => {
  it("passes -p, the compose file, then the arguments, and hands compose stdin, stdout, and its exit status", () => {
    const sandbox = makeStack();

    const run = pacca(
      ["compose", "exec", "-T", "backend", "sh", "-c", "cat; exit 3"],
      { sandbox, input: "piped\n" }
    );

    expect({ run, calls: callsAfterConfig(sandbox) }).toStrictEqual({
      calls: [
        {
          args: ["exec", "-T", "backend", "sh", "-c", "cat; exit 3"],
          overrides: [],
        },
        { args: ["info"], overrides: [] },
      ],
      run: { status: 3, stderr: "", stdout: "piped\n" },
    });
  });

  it("gives compose each linked repository's checkout as a real path, in place of pacca's own value, and nothing for a repository without a link", () => {
    const sandbox = makeStack(["pacca-control-plane", "pacca-cortex-api"]);

    const run = pacca(["compose", "ps"], {
      sandbox,
      env: { PACCA_CORTEX_API_DIR: "/elsewhere", PACCA_CORTEX_UI_DIR: "/ui" },
    });

    expect({
      status: run.status,
      calls: dockerCalls(sandbox).map(({ args, env }) => ({ args, env })),
    }).toStrictEqual({
      calls: [CONFIG, ["ps"]].map((args) => ({
        args: [...head(sandbox), ...args],
        env: {
          COMPOSE_PROJECT_NAME: "pacca-control-plane",
          PACCA_CONTROL_PLANE_DIR: path.join(
            sandbox.cwd,
            "pacca-control-plane",
            "dev"
          ),
          PACCA_CORTEX_API_DIR: path.join(
            sandbox.cwd,
            "pacca-cortex-api",
            "dev"
          ),
        },
      })),
      status: 0,
    });
  });

  it("adds --no-env-resolution to config", () => {
    const sandbox = makeStack();

    expect({
      run: pacca(["compose", "config", "-q"], { sandbox }),
      calls: callsAfterConfig(sandbox),
    }).toStrictEqual({
      calls: [{ args: ["config", "--no-env-resolution", "-q"], overrides: [] }],
      run: { status: 0, stderr: "", stdout: "" },
    });
  });

  it("passes options after the subcommand on, -p among them", () => {
    const sandbox = makeStack();

    expect({
      run: pacca(["compose", "run", "-p", "8080:80", "backend"], { sandbox }),
      calls: callsAfterConfig(sandbox),
    }).toStrictEqual({
      calls: [{ args: ["run", "-p", "8080:80", "backend"], overrides: [] }],
      run: { status: 0, stderr: "", stdout: "" },
    });
  });

  it("exits with compose's status when the daemon is down, and says so", () => {
    const sandbox = makeStack();

    const run = pacca(["compose", "exec", "-T", "backend", "true"], {
      sandbox,
      env: { PACCA_TEST_DOCKER_DAEMON: "down" },
    });

    expect(run).toStrictEqual({
      status: 1,
      stderr: `${DAEMON_WORDS}\n${problemText(
        "PACCA_DOCKER_DAEMON_DOWN",
        "docker's daemon does not answer `docker info`, and `pacca compose` needs it",
        "start Docker Desktop or the docker daemon (`sudo service docker start`), or join the docker group, then run `pacca compose` again"
      )}`,
      stdout: "",
    });
  });

  it("runs config with the daemon down, and asks the daemon nothing", () => {
    const sandbox = makeStack();

    const run = pacca(["compose", "config", "-q"], {
      sandbox,
      env: { PACCA_TEST_DOCKER_DAEMON: "down" },
    });

    expect({
      status: run.status,
      subcommands: dockerCalls(sandbox).map(({ args }) => args[5] ?? args[0]),
    }).toStrictEqual({ status: 0, subcommands: ["config", "config"] });
  });

  it("blames compose, not the daemon, when config fails with the daemon down", () => {
    const sandbox = makeStack();

    const run = pacca(["compose", "config", "-q"], {
      sandbox,
      env: {
        PACCA_TEST_DOCKER_DAEMON: "down",
        PACCA_TEST_DOCKER_FAIL: "quiet-config",
      },
    });

    expect({
      ...run,
      subcommands: dockerCalls(sandbox).map(({ args }) => args[5] ?? args[0]),
    }).toStrictEqual({
      status: 1,
      stderr: "yaml: line 3: mapping values are not allowed in this context\n",
      stdout: "",
      subcommands: ["config", "config"],
    });
  });
});

describe("pacca compose's arguments", () => {
  it.each([{ args: [] }, { args: ["--"] }])("exits 2 for $args", ({ args }) => {
    const sandbox = makeStack();

    expect({
      run: pacca(["compose", ...args], { sandbox }),
      calls: dockerCalls(sandbox),
    }).toStrictEqual({
      calls: [],
      run: {
        status: 2,
        stderr: problemText(
          "PACCA_USAGE",
          "missing required argument 'args'",
          USAGE_FIX
        ),
        stdout: "",
      },
    });
  });

  it.each([
    {
      args: ["-f", "other.yml", "ps"],
      why: "option '-f' (--file) is refused before the subcommand, since pacca passes the stack's compose file and project itself",
    },
    {
      args: ["--project-name=x", "up"],
      why: "option '--project-name=x' is refused before the subcommand, since pacca passes the stack's compose file and project itself",
    },
    {
      args: ["--weird", "logs", "-f", "x"],
      why: "option '-f' (--file) is refused, since pacca passes the stack's compose file and project itself, and after '--weird' it cannot tell which argument is the subcommand",
    },
  ])("refuses $args with exit 2, calling no docker", ({ args, why }) => {
    const sandbox = makeStack();

    expect({
      run: pacca(["compose", ...args], { sandbox }),
      calls: dockerCalls(sandbox),
    }).toStrictEqual({
      calls: [],
      run: {
        status: 2,
        stderr: problemText("PACCA_USAGE", why, USAGE_FIX),
        stdout: "",
      },
    });
  });

  it.each([{ args: ["--help"] }, { args: ["-h"] }])(
    "shows pacca's help for $args alone, calling no docker",
    ({ args }) => {
      const sandbox = makeStack();
      const run = pacca(["compose", ...args], { sandbox });

      expect({
        calls: dockerCalls(sandbox),
        status: run.status,
        usage: run.stdout.split("\n", 1)[0],
      }).toStrictEqual({
        calls: [],
        status: 0,
        usage: "Usage: pacca compose [--] <args...>",
      });
    }
  );

  it.each([
    { args: ["up", "--help"], passed: ["up", "--help"] },
    {
      args: ["--dry-run", "up", "--help"],
      passed: ["--dry-run", "up", "--help"],
    },
    { args: ["--", "--help"], passed: ["--help"] },
    { args: ["--", "-h"], passed: ["-h"] },
  ])("passes $passed to compose for $args", ({ args, passed }) => {
    const sandbox = makeStack();
    const run = pacca(["compose", ...args], { sandbox });

    expect({
      calls: callsAfterConfig(sandbox).map((call) => call.args),
      status: run.status,
      stdout: run.stdout.startsWith("Usage:  docker compose"),
    }).toStrictEqual({ calls: [passed], status: 0, stdout: true });
  });
});

describe("pacca compose and the workspace lock", () => {
  it.each([
    { args: ["up", "-d"] },
    { args: ["--profile", "x", "up", "-d"] },
    { args: ["run", "backend"] },
    { args: ["--weird", "ps"] },
  ])("takes the lock for $args, so it waits for another run", ({ args }) => {
    const sandbox = makeStack();
    const lock = plantLock(sandbox, `${process.pid}\n`);
    const run = pacca(["compose", ...args], { sandbox });

    expect({ calls: dockerCalls(sandbox), status: run.status }).toStrictEqual({
      calls: [],
      status: 75,
    });
    expect(run.stderr).toContain(
      `[PACCA_LOCK_HELD] another pacca run, pid ${process.pid}, holds the workspace lock '${lock}'`
    );
  });

  it.each([
    { args: ["ps"] },
    { args: ["config", "-q"] },
    { args: ["exec", "-T", "backend", "true"] },
    { args: ["logs", "backend"] },
    { args: ["--", "--help"] },
  ])("takes no lock for $args, so it runs beside another run", ({ args }) => {
    const sandbox = makeStack();

    plantLock(sandbox, `${process.pid}\n`);

    const run = pacca(["compose", ...args], { sandbox });

    expect({
      calls: callsAfterConfig(sandbox).length,
      status: run.status,
    }).toStrictEqual({ calls: 1, status: 0 });
  });

  it("holds the lock while compose runs a subcommand that takes it, and releases it after", () => {
    const sandbox = makeStack();
    const lock = lockOf(sandbox);
    const check = 'test -d "$1" && echo held || echo free';

    const during = (subcommand: string) =>
      pacca(["compose", subcommand, "backend", "sh", "-c", check, "sh", lock], {
        sandbox,
      }).stdout;

    expect({
      exec: during("exec"),
      run: during("run"),
      after: existsSync(lock),
    }).toStrictEqual({ after: false, exec: "free\n", run: "held\n" });
  });
});

describe("pacca compose's stopgap override", () => {
  it("passes the override the compose config gives now, after the compose file, and says what it changed", () => {
    const sandbox = makeStack();

    const run = pacca(["compose", "up", "-d"], { sandbox, env: RELOADING });

    expect({
      run,
      calls: callsAfterConfig(sandbox),
      kept: readFileSync(keptOverride(sandbox), "utf-8"),
    }).toStrictEqual({
      calls: [
        {
          args: ["-f", keptOverride(sandbox), "up", "-d"],
          overrides: [OVERRIDE],
        },
      ],
      kept: `${OVERRIDE}\n`,
      run: { status: 0, stderr: NOTES, stdout: "" },
    });
  });

  it("leaves out the notes with -q", () => {
    const sandbox = makeStack();

    expect(
      pacca(["-q", "compose", "up", "-d"], { sandbox, env: RELOADING }).stderr
    ).toBe("");
  });

  it("leaves .pacca/override.json untouched when its bytes would not change", () => {
    const sandbox = makeStack();
    const file = keptOverride(sandbox);
    const past = new Date("2026-01-01T00:00:00Z");

    pacca(["compose", "up", "-d"], { sandbox, env: RELOADING });
    utimesSync(file, past, past);

    const { ino } = statSync(file);

    pacca(["compose", "up", "-d"], { sandbox, env: RELOADING });

    const after = statSync(file);

    expect({ ino: after.ino, mtime: after.mtime }).toStrictEqual({
      ino,
      mtime: past,
    });
  });

  it("removes .pacca/override.json once no stopgap applies, and never passes it on", () => {
    const sandbox = makeStack();

    writeFileSync(keptOverride(sandbox), `${OVERRIDE}\n`);

    const run = pacca(["compose", "up", "-d"], { sandbox });

    expect({
      calls: callsAfterConfig(sandbox),
      left: overridesLeft(sandbox),
      status: run.status,
    }).toStrictEqual({
      calls: [{ args: ["up", "-d"], overrides: [] }],
      left: [],
      status: 0,
    });
  });

  it("passes an override of its own for a subcommand that takes no lock, leaves none behind, and never touches .pacca/override.json", () => {
    const sandbox = makeStack();

    writeFileSync(keptOverride(sandbox), "kept\n");

    const run = pacca(["compose", "exec", "-T", "backend", "true"], {
      sandbox,
      env: RELOADING,
    });

    const [call] = callsAfterConfig(sandbox);
    const [flag = "", file = "", ...rest] = call?.args ?? [];

    expect({
      flag,
      rest,
      dir: /^override-[^/]+$/u.test(
        path.relative(paccaDir(sandbox), path.dirname(file))
      ),
      kept: readFileSync(keptOverride(sandbox), "utf-8"),
      left: overridesLeft(sandbox),
      overrides: call?.overrides,
      status: run.status,
    }).toStrictEqual({
      dir: true,
      flag: "-f",
      kept: "kept\n",
      left: ["override.json"],
      overrides: [OVERRIDE],
      rest: ["exec", "-T", "backend", "true"],
      status: 0,
    });
  });

  it("passes no override for a subcommand that takes no lock when no stopgap applies", () => {
    const sandbox = makeStack();

    pacca(["compose", "ps"], { sandbox });

    expect({
      calls: callsAfterConfig(sandbox),
      left: overridesLeft(sandbox),
    }).toStrictEqual({ calls: [{ args: ["ps"], overrides: [] }], left: [] });
  });
});

describe("a stop signal during pacca compose", () => {
  it("passes a SIGTERM sent to pacca alone on to compose, exits with compose's status, and releases the lock", async () => {
    const sandbox = makeStack();

    const { child, finished } = startPacca(["compose", "run", "backend"], {
      sandbox,
      env: { PACCA_TEST_DOCKER_SLOW: "run" },
    });

    await napping(sandbox, "docker");
    child.kill("SIGTERM");

    const run = await finished;

    expect({
      ...run,
      lock: existsSync(lockOf(sandbox)),
      signals: readState(sandbox, "docker", "signals"),
    }).toStrictEqual({
      lock: false,
      signals: "TERM\n",
      status: 1,
      stderr: "",
      stdout: "",
    });
  });

  it("removes its own override when a SIGTERM stops it", async () => {
    const sandbox = makeStack();

    mkdirSync(paccaDir(sandbox), { recursive: true });

    const { child, finished } = startPacca(
      ["compose", "exec", "-T", "backend", "true"],
      { sandbox, env: { ...RELOADING, PACCA_TEST_DOCKER_SLOW: "exec" } }
    );

    await napping(sandbox, "docker");

    const during = overridesLeft(sandbox);

    child.kill("SIGTERM");

    const { status } = await finished;

    expect({
      status,
      after: overridesLeft(sandbox),
      during: during.length,
    }).toStrictEqual({ after: [], during: 1, status: 1 });
  });
});
