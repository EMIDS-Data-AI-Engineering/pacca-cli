import {
  mkdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vite-plus/test";

import { dockerCalls } from "../support/calls.ts";
import {
  binWith,
  GIT_VERSION,
  MAIN,
  makeCheckouts,
  makeSandbox,
  makeWorkspaceSandbox,
  pacca,
  problemText,
  toolsBin,
  writeConfig,
} from "../support/helpers.ts";
import type { Env, Sandbox } from "../support/helpers.ts";
import { deadPid, lockOf, plantLock } from "../support/lock.ts";
import { REPO_NAMES } from "../support/repos.ts";
import { composeFileOf, makeStack, startStack } from "../support/stack.ts";

const ORDER = [
  "git",
  "docker",
  "session-key-tools",
  "install-tools",
  "settings",
  "config",
  "launcher",
  "workspace",
  "lock",
  "stack",
] as const;

type Id = (typeof ORDER)[number];

const WIDTH = "session-key-tools".length;

const AGAIN = "then run `pacca doctor` again";

const MARKS = { fail: "✗", ok: "✓", skip: "-", warn: "!" } as const;

interface Check {
  readonly fix: string | null;
  readonly id: Id;
  readonly status: keyof typeof MARKS;
  readonly summary: string;
}

const check = (
  id: Id,
  status: Check["status"],
  summary: string,
  fix: string | null = null
) => ({ fix, id, status, summary }) satisfies Check;

const lineOf = ({ fix, id, status, summary }: Check) => [
  `${MARKS[status]} ${id.padEnd(WIDTH)}  ${summary}`,
  ...(fix === null ? [] : [`${" ".repeat(WIDTH + 4)}fix: ${fix}`]),
];

const text = (lines: readonly string[]) => [...lines, ""].join("\n");

const at = (bin: string, name: string) => `'${path.join(bin, name)}'`;

const launcherOf = ({ home }: Sandbox) =>
  path.join(home, ".local", "bin", "pacca");

const configMissing = ({ configFile }: Sandbox) =>
  `the config file '${configFile}' does not exist, so nothing is saved`;

const enclosing = ({ cwd }: Sandbox) =>
  `'${cwd}', from the current directory or above,`;

const EVERY_CHECKOUT = "is a workspace, and every repository has a checkout";

const NEVER_SYNCED =
  "is a workspace, but no repository has a checkout, so it was never synced";

const neverSynced = (found: string) =>
  lineOf(
    check("workspace", "warn", `${found} ${NEVER_SYNCED}`, "run `pacca sync`")
  )[0];

const healthy = (sandbox: Sandbox, bin: string) =>
  ({
    config: check("config", "ok", configMissing(sandbox)),
    docker: check(
      "docker",
      "ok",
      `docker at ${at(bin, "docker")}, server 29.9.3, compose plugin 5.7.1`
    ),
    git: check("git", "ok", `git ${GIT_VERSION}, at ${at(bin, "git")}`),
    launcher: check(
      "launcher",
      "ok",
      `there is no launcher '${launcherOf(sandbox)}'; \`pacca setup\` writes it`
    ),
    "install-tools": check(
      "install-tools",
      "ok",
      `node at ${at(bin, "node")}, npm at ${at(bin, "npm")}, pnpm at ${at(bin, "pnpm")}, and uv at ${at(bin, "uv")}`
    ),
    lock: check(
      "lock",
      "ok",
      `the workspace lock '${lockOf(sandbox)}' is free`
    ),
    "session-key-tools": check(
      "session-key-tools",
      "ok",
      `openssl at ${at(bin, "openssl")} and python3 at ${at(bin, "python3")}`
    ),
    settings: check(
      "settings",
      "ok",
      "every variable is valid, and nothing is saved"
    ),
    stack: check(
      "stack",
      "ok",
      "the compose file reads, and the stack is not running"
    ),
    workspace: check(
      "workspace",
      "ok",
      `${enclosing(sandbox)} ${EVERY_CHECKOUT}`
    ),
  }) satisfies Record<Id, Check>;

const checksOf = (
  sandbox: Sandbox,
  bin: string,
  ...changed: readonly Check[]
) => {
  const base = healthy(sandbox, bin);

  return ORDER.map((id) => changed.find((one) => one.id === id) ?? base[id]);
};

const report = (sandbox: Sandbox, bin: string, ...changed: readonly Check[]) =>
  text(checksOf(sandbox, bin, ...changed).flatMap(lineOf));

const doctorIn = (
  sandbox: Sandbox,
  {
    args = [],
    cwd = sandbox.cwd,
    env = {},
    without = [],
  }: {
    readonly args?: readonly string[];
    readonly cwd?: string;
    readonly env?: Env;
    readonly without?: readonly string[];
  } = {}
) => {
  const bin = toolsBin(sandbox, without);

  return {
    bin,
    run: pacca(["doctor", ...args], {
      cwd,
      sandbox,
      env: { ...env, PATH: bin },
    }),
  };
};

const parsed = (run: ReturnType<typeof pacca>) => {
  const stdout: unknown = JSON.parse(run.stdout);

  return { ...run, stdout };
};

const DOCTOR_FIX = `follow each failed check's fix, ${AGAIN}`;

const doctorFailed = (checks: string) =>
  problemText("PACCA_DOCTOR_FAILED", `the doctor ${checks} failed`, DOCTOR_FIX);

const NO_WORKSPACE_FIX =
  "name a workspace with -C <dir>, or run `pacca setup` inside one to save it";

const skippedBy = (id: Id, by: Id) =>
  check(
    id,
    "skip",
    `skipped, because the '${by}' check failed`,
    `follow the '${by}' check's fix, ${AGAIN}`
  );

const blockedBy = (by: Id) => skippedBy("stack", by);

const namedLock = (sandbox: Sandbox) =>
  `the workspace lock '${lockOf(sandbox)}'`;

const CLEARS_NEXT = "the next pacca run that takes it clears it";

const NO_WORKSPACE_SKIPS = [
  skippedBy("install-tools", "workspace"),
  skippedBy("lock", "workspace"),
  blockedBy("workspace"),
] as const;

const NO_PLANE_CHECKOUT = check(
  "stack",
  "skip",
  "pacca-control-plane has no checkout, so there is no compose file to read",
  `run \`pacca sync pacca-control-plane\`, ${AGAIN}`
);

const NO_DOCKER = check(
  "docker",
  "fail",
  "docker is not on PATH, and `ps`, `logs`, `compose`, `up`, `migrate`, and `down` need it",
  `install Docker Desktop or Docker Engine, ${AGAIN}`
);

const keyFile = (sandbox: Sandbox, name: string) =>
  path.join(path.dirname(composeFileOf(sandbox)), name);

const SIGNING = ".env.session-signing";
const VERIFY = ".env.session-verify";

describe("pacca doctor", () => {
  it("reports each check in the table's order, and exits 0 when none fails", () => {
    const sandbox = makeStack();
    const { bin, run } = doctorIn(sandbox);

    expect(run).toStrictEqual({
      status: 0,
      stderr: "",
      stdout: report(sandbox, bin),
    });
  });

  it("asks docker only questions: its version, its daemon, its plugin, the compose config, and ps", () => {
    const sandbox = makeStack();

    doctorIn(sandbox);

    const compose = `compose -p pacca-control-plane -f ${composeFileOf(sandbox)}`;

    expect(
      dockerCalls(sandbox)
        .map(({ args }) => args.join(" "))
        .toSorted()
    ).toStrictEqual(
      [
        "compose version",
        "info",
        "version --format {{.Server.Version}}",
        `${compose} config --format json --no-env-resolution`,
        `${compose} ps --all --format json`,
      ].toSorted()
    );
  });

  it("finds the workspace from a subdirectory of it", () => {
    const sandbox = makeStack();
    const below = path.join(sandbox.cwd, "pacca-cortex-api", "dev", "src");

    mkdirSync(below, { recursive: true });

    const { bin, run } = doctorIn(sandbox, { cwd: below });

    expect(run).toStrictEqual({
      status: 0,
      stderr: "",
      stdout: report(sandbox, bin),
    });
  });

  it("warns about each repository with no checkout, and still exits 0", () => {
    const sandbox = makeStack(
      REPO_NAMES.filter(
        (repo) => repo !== "pacca-cortex-ui" && repo !== "pacca-agent-runner"
      )
    );

    const { bin, run } = doctorIn(sandbox);

    expect(run).toStrictEqual({
      status: 0,
      stderr: "",
      stdout: report(
        sandbox,
        bin,
        check(
          "workspace",
          "warn",
          `${enclosing(sandbox)} is a workspace, but 2 repositories have no checkout: pacca-cortex-ui and pacca-agent-runner`,
          "run `pacca sync pacca-cortex-ui pacca-agent-runner`"
        )
      ),
    });
  });

  it("counts a link that leads nowhere as no checkout", () => {
    const sandbox = makeStack();

    rmSync(path.join(sandbox.cwd, "pacca-cortex-ui", "dev"), {
      recursive: true,
    });

    const { bin, run } = doctorIn(sandbox);

    expect(run.stdout).toBe(
      report(
        sandbox,
        bin,
        check(
          "workspace",
          "warn",
          `${enclosing(sandbox)} is a workspace, but pacca-cortex-ui has no checkout`,
          "run `pacca sync pacca-cortex-ui`"
        )
      )
    );
  });

  it("says a workspace with no checkout at all was never synced, skips the stack, and exits 0", () => {
    const sandbox = makeWorkspaceSandbox();
    const { bin, run } = doctorIn(sandbox);

    expect(run).toStrictEqual({
      status: 0,
      stderr: "",
      stdout: report(
        sandbox,
        bin,
        check(
          "workspace",
          "warn",
          `${enclosing(sandbox)} ${NEVER_SYNCED}`,
          "run `pacca sync`"
        ),
        NO_PLANE_CHECKOUT
      ),
    });
  });

  it("fails the workspace check outside a workspace, skips the stack, and exits 1 with every check reported", () => {
    const sandbox = makeSandbox();
    const { bin, run } = doctorIn(sandbox);

    expect(run).toStrictEqual({
      status: 1,
      stderr: doctorFailed("check 'workspace'"),
      stdout: report(
        sandbox,
        bin,
        check(
          "workspace",
          "fail",
          `no workspace at or above '${sandbox.cwd}', and none was given or saved`,
          NO_WORKSPACE_FIX
        ),
        ...NO_WORKSPACE_SKIPS
      ),
    });
  });

  it("lists every invalid variable and every problem in the saved config", () => {
    const sandbox = makeStack();
    const file = `config file '${sandbox.configFile}'`;

    writeConfig(
      sandbox.configFile,
      JSON.stringify({ branch: "a..b", colour: true })
    );

    const { bin, run } = doctorIn(sandbox, {
      env: { PACCA_BRANCH: "x..y", PACCA_JOBS: "0" },
    });

    expect(run).toStrictEqual({
      status: 1,
      stderr: doctorFailed("check 'settings'"),
      stdout: report(
        sandbox,
        bin,
        check(
          "settings",
          "fail",
          [
            "variable PACCA_BRANCH 'x..y' is not a valid branch name",
            "variable PACCA_JOBS '0' is not a whole number from 1 to 32",
            `${file} has branch "a..b", which is not a valid branch name`,
            `${file} has an unknown key 'colour', set to true`,
          ].join("; "),
          [
            "set PACCA_BRANCH to a valid branch name, or unset it",
            "set PACCA_JOBS to a whole number from 1 to 32, or unset it",
            "fix it, or delete it and run `pacca setup` again",
          ].join("; ")
        ),
        check("config", "ok", `the config file is '${sandbox.configFile}'`)
      ),
    });
  });

  it("answers in JSON with ok: false, PACCA_DOCTOR_FAILED, and every check", () => {
    const sandbox = makeSandbox();

    const { bin, run } = doctorIn(sandbox, {
      args: ["--json"],
      env: { PACCA_JOBS: "0" },
    });

    expect(parsed(run)).toStrictEqual({
      status: 1,
      stderr: doctorFailed("checks 'settings' and 'workspace'"),
      stdout: {
        schemaVersion: 1,
        command: "doctor",
        ok: false,
        errors: [
          {
            code: "PACCA_DOCTOR_FAILED",
            message: "the doctor checks 'settings' and 'workspace' failed",
            fix: DOCTOR_FIX,
          },
        ],
        result: {
          checks: checksOf(
            sandbox,
            bin,
            check(
              "settings",
              "fail",
              "variable PACCA_JOBS '0' is not a whole number from 1 to 32",
              "set PACCA_JOBS to a whole number from 1 to 32, or unset it"
            ),
            check(
              "workspace",
              "fail",
              `no workspace at or above '${sandbox.cwd}', and none was given or saved`,
              NO_WORKSPACE_FIX
            ),
            ...NO_WORKSPACE_SKIPS
          ),
        },
      },
    });
  });

  it("answers in JSON with ok: true when no check fails, though some warn or skip", () => {
    const sandbox = makeWorkspaceSandbox();
    const { bin, run } = doctorIn(sandbox, { args: ["--json"] });

    expect(parsed(run)).toStrictEqual({
      status: 0,
      stderr: "",
      stdout: {
        schemaVersion: 1,
        command: "doctor",
        ok: true,
        result: {
          checks: checksOf(
            sandbox,
            bin,
            check(
              "workspace",
              "warn",
              `${enclosing(sandbox)} ${NEVER_SYNCED}`,
              "run `pacca sync`"
            ),
            NO_PLANE_CHECKOUT
          ),
        },
      },
    });
  });

  it("reports every check when the config file is invalid and docker is missing", () => {
    const sandbox = makeStack();

    writeConfig(sandbox.configFile, JSON.stringify({ branch: "a..b" }));

    const { bin, run } = doctorIn(sandbox, {
      args: ["--json"],
      without: ["docker"],
    });

    expect(parsed(run)).toStrictEqual({
      status: 1,
      stderr: doctorFailed("checks 'docker' and 'settings'"),
      stdout: {
        schemaVersion: 1,
        command: "doctor",
        ok: false,
        errors: [
          {
            code: "PACCA_DOCTOR_FAILED",
            message: "the doctor checks 'docker' and 'settings' failed",
            fix: DOCTOR_FIX,
          },
        ],
        result: {
          checks: checksOf(
            sandbox,
            bin,
            NO_DOCKER,
            check(
              "settings",
              "fail",
              `config file '${sandbox.configFile}' has branch "a..b", which is not a valid branch name`,
              "fix it, or delete it and run `pacca setup` again"
            ),
            check("config", "ok", `the config file is '${sandbox.configFile}'`),
            blockedBy("docker")
          ),
        },
      },
    });
  });

  it("fails the git check when git is not on PATH, and still reports the others", () => {
    const sandbox = makeStack();
    const { bin, run } = doctorIn(sandbox, { without: ["git"] });

    expect(run).toStrictEqual({
      status: 1,
      stderr: doctorFailed("check 'git'"),
      stdout: report(
        sandbox,
        bin,
        check(
          "git",
          "fail",
          "git is not on PATH, and `status`, `sync`, `link`, `install`, `up --sync`, and the half-running hints of `up` need it",
          `install git, ${AGAIN}`
        )
      ),
    });
  });

  it.each([
    { name: "prints no version", script: "echo 'not git' >&2; exit 1" },
    {
      name: "prints a version but fails",
      script: "echo 'git version 2.50.1'; echo 'not git' >&2; exit 1",
    },
  ])("fails the git check when the git on PATH $name", ({ script }) => {
    const sandbox = makeStack();
    const bin = binWith(sandbox, { git: script });

    const { status, stderr, stdout } = pacca(["doctor"], {
      sandbox,
      env: {
        PATH: [bin, toolsBin(sandbox, ["git"])].join(path.delimiter),
      },
    });

    expect({
      status,
      stderr,
      lines: stdout.split("\n").slice(0, 2),
    }).toStrictEqual({
      lines: lineOf(
        check(
          "git",
          "fail",
          `${at(bin, "git")} is on PATH, but \`git --version\` printed no version`,
          `reinstall git, ${AGAIN}`
        )
      ),
      status: 1,
      stderr: `not git\n${doctorFailed("check 'git'")}`,
    });
  });

  it("fails the docker check when docker is not on PATH, and skips the stack", () => {
    const sandbox = makeStack();
    const { bin, run } = doctorIn(sandbox, { without: ["docker"] });

    expect(run).toStrictEqual({
      status: 1,
      stderr: doctorFailed("check 'docker'"),
      stdout: report(sandbox, bin, NO_DOCKER, blockedBy("docker")),
    });
  });

  it.each([
    {
      env: { PACCA_TEST_DOCKER_DAEMON: "down" },
      fix: "start Docker Desktop or the docker daemon (`sudo service docker start`), or join the docker group",
      name: "the daemon does not answer",
      summary: "docker's daemon does not answer `docker info`",
    },
    {
      env: { PACCA_TEST_DOCKER_COMPOSE: "missing" },
      fix: "install the Docker Compose plugin",
      name: "docker has no compose plugin",
      summary: "docker has no compose plugin of version 2 or later",
    },
    {
      env: { PACCA_TEST_DOCKER_COMPOSE_VERSION: "1.29.2" },
      fix: "install the Docker Compose plugin",
      name: "the compose plugin is version 1",
      summary: "docker's compose plugin is version 1.29.2, older than 2",
    },
    {
      env: {
        PACCA_TEST_DOCKER_COMPOSE: "missing",
        PACCA_TEST_DOCKER_DAEMON: "down",
      },
      fix: "install the Docker Compose plugin; start Docker Desktop or the docker daemon (`sudo service docker start`), or join the docker group",
      name: "the plugin is missing and the daemon does not answer",
      summary:
        "docker has no compose plugin of version 2 or later; docker's daemon does not answer `docker info`",
    },
  ])(
    "fails the docker check with each fault when $name, and skips the stack",
    ({ env, fix, summary }) => {
      const sandbox = makeStack();
      const { bin, run } = doctorIn(sandbox, { env });

      expect(run).toStrictEqual({
        status: 1,
        stderr: doctorFailed("check 'docker'"),
        stdout: report(
          sandbox,
          bin,
          check("docker", "fail", summary, `${fix}, ${AGAIN}`),
          blockedBy("docker")
        ),
      });
    }
  );

  it("reports the stack up when every service is", () => {
    const sandbox = makeStack();

    startStack(sandbox);

    const { bin, run } = doctorIn(sandbox);

    expect(run).toStrictEqual({
      status: 0,
      stderr: "",
      stdout: report(
        sandbox,
        bin,
        check("stack", "ok", "the compose file reads, and the stack is up")
      ),
    });
  });

  it("warns when the stack is not up, naming each service and its logs, and still exits 0", () => {
    const sandbox = makeStack();

    startStack(sandbox, { PACCA_TEST_DOCKER_FAIL: "up" });

    const { bin, run } = doctorIn(sandbox);

    expect(run).toStrictEqual({
      status: 0,
      stderr: "",
      stdout: report(
        sandbox,
        bin,
        check(
          "stack",
          "warn",
          "the compose file reads, but the stack is not up: backend keeps restarting (exit status 1)",
          "see why with `pacca logs backend`"
        )
      ),
    });
  });

  it("fails the stack check with compose's own words when compose cannot read the file", () => {
    const sandbox = makeStack();

    const { bin, run } = doctorIn(sandbox, {
      env: { PACCA_TEST_DOCKER_FAIL: "config" },
    });

    expect(run).toStrictEqual({
      status: 1,
      stderr: `yaml: line 3: mapping values are not allowed in this context\n${doctorFailed("check 'stack'")}`,
      stdout: report(
        sandbox,
        bin,
        check(
          "stack",
          "fail",
          `compose cannot read '${composeFileOf(sandbox)}': \`docker compose config\` exited with status 1`,
          `fix the compose file as compose's message above says, ${AGAIN}`
        )
      ),
    });
  });

  it("fails the stack check when pacca-control-plane's checkout has no compose file", () => {
    const sandbox = makeWorkspaceSandbox();

    makeCheckouts(sandbox.cwd);

    const { bin, run } = doctorIn(sandbox);

    expect(run).toStrictEqual({
      status: 1,
      stderr: doctorFailed("check 'stack'"),
      stdout: report(
        sandbox,
        bin,
        check(
          "stack",
          "fail",
          `pacca-control-plane's checkout has no compose file '${composeFileOf(sandbox)}'`,
          `link pacca-control-plane to a branch whose checkout has docker-compose.yml with \`pacca link pacca-control-plane <branch>\`, ${AGAIN}`
        )
      ),
    });
  });

  it("fails the stack check with compose's own words when compose ps fails", () => {
    const sandbox = makeStack();

    const { bin, run } = doctorIn(sandbox, {
      env: { PACCA_TEST_DOCKER_FAIL: "ps" },
    });

    expect(run).toStrictEqual({
      status: 1,
      stderr: `Error response from daemon: context deadline exceeded\n${doctorFailed("check 'stack'")}`,
      stdout: report(
        sandbox,
        bin,
        check(
          "stack",
          "fail",
          "`docker compose ps --all --format json` exited with status 1: Error response from daemon: context deadline exceeded",
          `fix what compose reports above, ${AGAIN}`
        )
      ),
    });
  });

  it("fails the session-key-tools check when a tool is missing and so are the session key files", () => {
    const sandbox = makeStack();
    const { bin, run } = doctorIn(sandbox, { without: ["openssl"] });
    const files = `'${keyFile(sandbox, SIGNING)}' and '${keyFile(sandbox, VERIFY)}'`;

    expect(run).toStrictEqual({
      status: 1,
      stderr: doctorFailed("check 'session-key-tools'"),
      stdout: report(
        sandbox,
        bin,
        check(
          "session-key-tools",
          "fail",
          `openssl is not on PATH; ${files} are missing, so \`up\` will run the session key script, which needs it`,
          `install openssl, ${AGAIN}`
        )
      ),
    });
  });

  it("fails the session-key-tools check, naming both tools, when half the session key is missing", () => {
    const sandbox = makeStack();

    writeFileSync(keyFile(sandbox, SIGNING), "");

    const { bin, run } = doctorIn(sandbox, {
      without: ["openssl", "python3"],
    });

    expect(run.stdout).toBe(
      report(
        sandbox,
        bin,
        check(
          "session-key-tools",
          "fail",
          `openssl and python3 are not on PATH; '${keyFile(sandbox, VERIFY)}' is missing, so \`up\` will run the session key script, which needs them`,
          `install openssl and python3, ${AGAIN}`
        )
      )
    );
  });

  it("passes the session-key-tools check without the tools when both session key files exist", () => {
    const sandbox = makeStack();

    writeFileSync(keyFile(sandbox, SIGNING), "");
    writeFileSync(keyFile(sandbox, VERIFY), "");

    const { bin, run } = doctorIn(sandbox, { without: ["python3"] });

    expect(run).toStrictEqual({
      status: 0,
      stderr: "",
      stdout: report(
        sandbox,
        bin,
        check(
          "session-key-tools",
          "ok",
          "python3 is not on PATH, but it is not needed now: both session key files exist"
        )
      ),
    });
  });

  it("passes the session-key-tools check without the tools when the compose config reads no session key", () => {
    const sandbox = makeStack();
    const file = composeFileOf(sandbox);

    writeFileSync(
      file,
      readFileSync(file, "utf-8").replaceAll(
        / {4}env_file:\n {6}- path: \S+\n {8}required: false\n/gu,
        ""
      )
    );

    const { bin, run } = doctorIn(sandbox, {
      without: ["openssl", "python3"],
    });

    expect(run).toStrictEqual({
      status: 0,
      stderr: "",
      stdout: report(
        sandbox,
        bin,
        check(
          "session-key-tools",
          "ok",
          "openssl and python3 are not on PATH, but they are not needed now: the compose config reads no session key file"
        )
      ),
    });
  });

  it("skips the session-key-tools check when a tool is missing and the compose config cannot be read", () => {
    const sandbox = makeStack();

    const { run } = doctorIn(sandbox, {
      env: { PACCA_TEST_DOCKER_FAIL: "config" },
      without: ["openssl"],
    });

    expect({
      status: run.status,
      lines: run.stdout.split("\n").slice(2, 4),
    }).toStrictEqual({
      lines: lineOf(
        check(
          "session-key-tools",
          "skip",
          "openssl is not on PATH, and whether the session key script will run is unknown until the compose config reads",
          `follow the 'stack' check's fix, ${AGAIN}`
        )
      ),
      status: 1,
    });
  });

  it("skips the session-key-tools check, pointing at the docker check, when a tool and docker are both missing", () => {
    const sandbox = makeStack();

    const { run } = doctorIn(sandbox, { without: ["docker", "python3"] });

    expect(run.stdout.split("\n").slice(3, 5)).toStrictEqual(
      lineOf(
        check(
          "session-key-tools",
          "skip",
          "python3 is not on PATH, and whether the session key script will run is unknown until the compose config reads",
          `follow the 'docker' check's fix, ${AGAIN}`
        )
      )
    );
  });

  it("counts a directory where a session key file belongs as a missing key", () => {
    const sandbox = makeStack();

    mkdirSync(keyFile(sandbox, SIGNING));
    writeFileSync(keyFile(sandbox, VERIFY), "");

    const { run } = doctorIn(sandbox, { without: ["openssl"] });

    expect(run.stdout.split("\n").slice(2, 4)).toStrictEqual(
      lineOf(
        check(
          "session-key-tools",
          "fail",
          `openssl is not on PATH; '${keyFile(sandbox, SIGNING)}' is missing, so \`up\` will run the session key script, which needs it`,
          `install openssl, ${AGAIN}`
        )
      )
    );
  });

  it("passes the install-tools check without uv when no checkout's files need it", () => {
    const sandbox = makeStack();
    const { bin, run } = doctorIn(sandbox, { without: ["uv"] });

    expect(run).toStrictEqual({
      status: 0,
      stderr: "",
      stdout: report(
        sandbox,
        bin,
        check(
          "install-tools",
          "ok",
          `node at ${at(bin, "node")}, npm at ${at(bin, "npm")}, and pnpm at ${at(bin, "pnpm")}; uv is not on PATH, but no checkout needs it`
        )
      ),
    });
  });

  it("warns without uv, naming each repository whose files need it, and still exits 0", () => {
    const sandbox = makeStack();

    writeFileSync(
      path.join(sandbox.cwd, "pacca-cortex-api", "dev", "requirements.txt"),
      "fastapi\n"
    );
    writeFileSync(
      path.join(sandbox.cwd, "pacca-connector-code", "dev", "pyproject.toml"),
      "[project]\nname = 'connector'\n"
    );

    const { bin, run } = doctorIn(sandbox, { without: ["uv"] });

    expect(run).toStrictEqual({
      status: 0,
      stderr: "",
      stdout: report(
        sandbox,
        bin,
        check(
          "install-tools",
          "warn",
          `node at ${at(bin, "node")}, npm at ${at(bin, "npm")}, and pnpm at ${at(bin, "pnpm")}; uv is not on PATH, and pacca-cortex-api and pacca-connector-code need it`,
          `install uv, ${AGAIN}`
        )
      ),
    });
  });

  it.each([
    {
      name: "warns when a UI's image runs another Node major than the node on PATH",
      status: "warn",
      summary:
        "; pacca-cortex-ui's image runs Node 22, but the node on PATH is Node 26",
      version: "v26.13.1",
    },
    {
      name: "passes when the majors match",
      status: "ok",
      summary: "",
      version: "v22.12.0",
    },
  ] as const)("$name", ({ status, summary, version }) => {
    const sandbox = makeStack();
    const ui = path.join(sandbox.cwd, "pacca-cortex-ui", "dev");

    writeFileSync(path.join(ui, "package.json"), "{}\n");
    writeFileSync(path.join(ui, "package-lock.json"), "{}\n");
    writeFileSync(path.join(ui, "Dockerfile"), "FROM node:22-alpine\n");

    const { bin, run } = doctorIn(sandbox, {
      env: { PACCA_TEST_NODE_VERSION: version },
    });

    const found = `node at ${at(bin, "node")}, npm at ${at(bin, "npm")}, pnpm at ${at(bin, "pnpm")}, and uv at ${at(bin, "uv")}`;

    expect(run.stdout).toBe(
      report(
        sandbox,
        bin,
        check(
          "install-tools",
          status,
          `${found}${summary}`,
          status === "ok"
            ? null
            : `run \`pacca install pacca-cortex-ui\` with Node 22 first on PATH, ${AGAIN}`
        )
      )
    );
  });

  it("compares no Node major for a repository with no Node packages, though its Dockerfile has a Node stage", () => {
    const sandbox = makeStack();
    const api = path.join(sandbox.cwd, "pacca-cortex-api", "dev");

    writeFileSync(path.join(api, "requirements.txt"), "fastapi\n");
    writeFileSync(
      path.join(api, "Dockerfile"),
      "FROM node:22 AS assets\nRUN true\nFROM python:3.12-slim\n"
    );

    const { bin, run } = doctorIn(sandbox);

    expect(run.stdout).toBe(report(sandbox, bin));
  });

  it.each([
    {
      name: "a running pid holds it",
      pid: () => process.pid,
      summary: (named: string, pid: number) =>
        `pid ${pid}, which is running, holds ${named}`,
    },
    {
      name: "a pid that is no longer running left it",
      pid: deadPid,
      summary: (named: string, pid: number) =>
        `${named} was left by pid ${pid}, which is no longer running, and ${CLEARS_NEXT}`,
    },
  ])("reports the lock ok when $name, and exits 0", ({ pid, summary }) => {
    const sandbox = makeStack();
    const holder = pid();

    plantLock(sandbox, `${holder}\n`);

    const { bin, run } = doctorIn(sandbox);

    expect(run).toStrictEqual({
      status: 0,
      stderr: "",
      stdout: report(
        sandbox,
        bin,
        check("lock", "ok", summary(namedLock(sandbox), holder))
      ),
    });
  });

  it.each([
    {
      ageMs: 0,
      name: "a run has made it and not yet written its pid",
      summary: (named: string) => `a pacca run is taking ${named}`,
    },
    {
      ageMs: 60_000,
      name: "it has no pid and is a minute old",
      summary: (named: string) =>
        `${named} has no pid and is more than 10 seconds old, and ${CLEARS_NEXT}`,
    },
  ])("reports the lock ok when $name, and exits 0", ({ ageMs, summary }) => {
    const sandbox = makeStack();

    plantLock(sandbox, null, { ageMs });

    const { bin, run } = doctorIn(sandbox);

    expect(run).toStrictEqual({
      status: 0,
      stderr: "",
      stdout: report(
        sandbox,
        bin,
        check("lock", "ok", summary(namedLock(sandbox)))
      ),
    });
  });

  it("fails the lock check when a file is where the lock goes, still checks the stack, and exits 1", () => {
    const sandbox = makeStack();
    const lock = lockOf(sandbox);

    writeFileSync(lock, "");

    const { bin, run } = doctorIn(sandbox);

    expect(run).toStrictEqual({
      status: 1,
      stderr: doctorFailed("check 'lock'"),
      stdout: report(
        sandbox,
        bin,
        check(
          "lock",
          "fail",
          `'${lock}' is not a directory, so it cannot be the workspace lock`,
          `move '${lock}' aside, ${AGAIN}`
        )
      ),
    });
  });

  it("takes -C, then PACCA_WORKSPACE, then the enclosing workspace, then the saved one", () => {
    const sandbox = makeWorkspaceSandbox();

    const workspace = (name: string) => {
      const dir = path.join(sandbox.home, name);

      mkdirSync(path.join(dir, ".pacca", "checkouts"), { recursive: true });

      return dir;
    };

    const named = {
      flag: workspace("flag"),
      saved: workspace("saved"),
      variable: workspace("variable"),
    };

    const below = path.join(sandbox.cwd, "deep", "below");

    mkdirSync(below, { recursive: true });
    writeConfig(sandbox.configFile, JSON.stringify({ workspace: named.saved }));

    const workspaceLine = (
      args: readonly string[],
      cwd: string,
      variable: string | null
    ) =>
      pacca([...args, "doctor"], {
        cwd,
        sandbox,
        env: { PACCA_WORKSPACE: variable },
      })
        .stdout.split("\n")
        .find((line) => line.startsWith("! workspace"));

    expect([
      workspaceLine(["-C", named.flag], below, named.variable),
      workspaceLine([], below, named.variable),
      workspaceLine([], below, null),
      workspaceLine([], sandbox.home, null),
    ]).toStrictEqual([
      neverSynced(`'${named.flag}', from -C,`),
      neverSynced(`'${named.variable}', from PACCA_WORKSPACE,`),
      neverSynced(enclosing(sandbox)),
      neverSynced(`'${named.saved}', from the saved config,`),
    ]);
  });
});

const ENTRY = realpathSync(MAIN);

const binOf = (sandbox: Sandbox) => path.dirname(launcherOf(sandbox));

const savedConfig = (sandbox: Sandbox) =>
  check("config", "ok", `the config file is '${sandbox.configFile}'`);

const savedSettings = check(
  "settings",
  "ok",
  "every variable and the saved config are valid"
);

const setUp = () => {
  const sandbox = makeStack();

  expect(pacca(["--quiet", "setup"], { sandbox }).status).toBe(0);

  return sandbox;
};

const withLauncher = (sandbox: Sandbox, bin: string, launcher: Check) =>
  report(sandbox, bin, savedConfig(sandbox), savedSettings, launcher);

describe("the launcher check", () => {
  it("fails when pacca's launcher is in place and the node on PATH reports version 22", () => {
    const sandbox = setUp();

    const { bin, run } = doctorIn(sandbox, {
      env: { PACCA_TEST_NODE_VERSION: "v22.12.0" },
    });

    expect(run).toStrictEqual({
      status: 1,
      stderr: doctorFailed("check 'launcher'"),
      stdout: withLauncher(
        sandbox,
        bin,
        check(
          "launcher",
          "fail",
          `the launcher '${launcherOf(sandbox)}' is pacca's, but the node on PATH, ${at(bin, "node")}, is version 'v22.12.0', and pacca needs Node 26 or later; '${binOf(sandbox)}' is not on PATH`,
          `install Node 26 or later (https://nodejs.org/en/download) and put it first on PATH; add '${binOf(sandbox)}' to PATH, ${AGAIN}`
        )
      ),
    });
  });

  it("fails when pacca's launcher is in place and PATH has no node", () => {
    const sandbox = setUp();
    const { bin, run } = doctorIn(sandbox, { without: ["node"] });

    expect(run).toStrictEqual({
      status: 1,
      stderr: doctorFailed("check 'launcher'"),
      stdout: report(
        sandbox,
        bin,
        savedConfig(sandbox),
        savedSettings,
        check(
          "install-tools",
          "ok",
          `npm at ${at(bin, "npm")}, pnpm at ${at(bin, "pnpm")}, and uv at ${at(bin, "uv")}; node is not on PATH, but no checkout needs it`
        ),
        check(
          "launcher",
          "fail",
          `the launcher '${launcherOf(sandbox)}' is pacca's, but node is not on PATH, and pacca needs Node 26 or later; '${binOf(sandbox)}' is not on PATH`,
          `install Node 26 or later (https://nodejs.org/en/download) and put it first on PATH; add '${binOf(sandbox)}' to PATH, ${AGAIN}`
        )
      ),
    });
  });

  it("fails when pacca's launcher is in place and the node on PATH prints no version", () => {
    const sandbox = setUp();

    const { bin, run } = doctorIn(sandbox, {
      env: { PACCA_TEST_NODE_VERSION: "" },
    });

    expect(run).toStrictEqual({
      status: 1,
      stderr: doctorFailed("check 'launcher'"),
      stdout: withLauncher(
        sandbox,
        bin,
        check(
          "launcher",
          "fail",
          `the launcher '${launcherOf(sandbox)}' is pacca's, but the node on PATH, ${at(bin, "node")}, printed no version for \`node --version\`; '${binOf(sandbox)}' is not on PATH`,
          `install Node 26 or later (https://nodejs.org/en/download) and put it first on PATH; add '${binOf(sandbox)}' to PATH, ${AGAIN}`
        )
      ),
    });
  });

  it("passes when pacca's launcher runs this pacca with Node 26 and its directory is on PATH", () => {
    const sandbox = setUp();
    const bin = toolsBin(sandbox);

    const run = pacca(["doctor"], {
      sandbox,
      env: { PATH: [bin, binOf(sandbox)].join(path.delimiter) },
    });

    expect(run).toStrictEqual({
      status: 0,
      stderr: "",
      stdout: withLauncher(
        sandbox,
        bin,
        check(
          "launcher",
          "ok",
          `the launcher '${launcherOf(sandbox)}' runs this pacca with node v26.13.1 at ${at(bin, "node")}, and '${binOf(sandbox)}' is on PATH`
        )
      ),
    });
  });

  it("warns when pacca's launcher runs another pacca", () => {
    const sandbox = setUp();
    const launcher = launcherOf(sandbox);
    const other = "/elsewhere/cli-next/src/main.ts";

    writeFileSync(
      launcher,
      readFileSync(launcher, "utf-8").replace(`'${ENTRY}'`, `'${other}'`)
    );

    const bin = toolsBin(sandbox);

    const run = pacca(["doctor"], {
      sandbox,
      env: { PATH: [bin, binOf(sandbox)].join(path.delimiter) },
    });

    expect(run).toStrictEqual({
      status: 0,
      stderr: "",
      stdout: withLauncher(
        sandbox,
        bin,
        check(
          "launcher",
          "warn",
          `the launcher '${launcher}' is pacca's, but it runs '${other}', not this pacca's '${ENTRY}'`,
          `run \`node ${ENTRY} setup\` to point it at this pacca, ${AGAIN}`
        )
      ),
    });
  });

  it("warns when someone else's file is in the launcher's place, whatever node is on PATH", () => {
    const sandbox = makeStack();
    const launcher = launcherOf(sandbox);

    mkdirSync(binOf(sandbox), { recursive: true });
    writeFileSync(launcher, "#!/bin/sh\necho mine\n");

    const { bin, run } = doctorIn(sandbox, {
      env: { PACCA_TEST_NODE_VERSION: "v22.12.0" },
    });

    expect(run).toStrictEqual({
      status: 0,
      stderr: "",
      stdout: report(
        sandbox,
        bin,
        check(
          "launcher",
          "warn",
          `'${launcher}' is not a launcher \`pacca setup\` made, so \`pacca\` runs something else`,
          `move '${launcher}' aside and run \`node ${ENTRY} setup\`, ${AGAIN}`
        )
      ),
    });
  });
});
