import { spawn, spawnSync } from "node:child_process";
import { once } from "node:events";
import {
  chmodSync,
  mkdirSync,
  mkdtempSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { expect, inject, onTestFinished } from "vite-plus/test";

import { TEST_ORG } from "../fixture/build.ts";
import { FIXTURE_BIN, onPath, REAL_GIT } from "./programs.ts";
import { REPO_NAMES } from "./repos.ts";

export const MAIN = fileURLToPath(
  new URL("../../src/main.ts", import.meta.url)
);

const DOCS = new URL("../../docs/diagnostics.md", import.meta.url).href;

export const GIT_VERSION = "2.50.1";

export const SECRET = "hunter2";

export const problemText = (code: string, why: string, fix: string) =>
  [
    `[${code}] ${why}`,
    `├▶ fix: ${fix}`,
    `╰▶ see: ${DOCS}#${code.toLowerCase()}`,
    "",
  ].join("\n");

export const makeSandbox = () => {
  const root = realpathSync(mkdtempSync(path.join(tmpdir(), "pacca-test-")));

  onTestFinished(() => {
    rmSync(root, { force: true, recursive: true });
  });

  const dirs = {
    configHome: path.join(root, "config"),
    cwd: path.join(root, "cwd"),
    home: path.join(root, "home"),
  };

  for (const dir of Object.values(dirs)) {
    mkdirSync(dir);
  }

  return {
    ...dirs,
    root,
    configFile: path.join(dirs.configHome, "pacca", "config.json"),
  };
};

export type Sandbox = ReturnType<typeof makeSandbox>;

export const makeWorkspaceSandbox = () => {
  const sandbox = makeSandbox();

  mkdirSync(path.join(sandbox.cwd, ".pacca", "checkouts"), { recursive: true });

  return sandbox;
};

export const binWith = (
  { root }: Sandbox,
  programs: Readonly<Record<string, string>>
) => {
  const bin = path.join(root, "bin");

  mkdirSync(bin, { recursive: true });

  for (const [name, script] of Object.entries(programs)) {
    writeFileSync(path.join(bin, name), `#!/bin/sh\n${script}\n`);
    chmodSync(path.join(bin, name), 0o755);
  }

  return bin;
};

const STUB_UTILITIES = [
  "cat",
  "dirname",
  "env",
  "grep",
  "mkdir",
  "rm",
  "rmdir",
  "sed",
  "sleep",
  "sort",
];

/**
 * A PATH directory of links to the stubs, and to the real programs the stubs
 * and pacca's checks run, leaving out each one named in `without`.
 */
export const toolsBin = (
  { root }: Sandbox,
  without: readonly string[] = []
) => {
  const bin = mkdtempSync(path.join(root, "tools-"));

  const programs = [
    ...["docker", "git", "node", "npm", "pnpm", "uv"].map(
      (name) => [name, path.join(FIXTURE_BIN, name)] as const
    ),
    ...["openssl", "python3", ...STUB_UTILITIES].map(
      (name) => [name, onPath(name)] as const
    ),
  ] as const;

  for (const [name, target] of programs) {
    if (!without.includes(name)) {
      symlinkSync(target, path.join(bin, name));
    }
  }

  return bin;
};

export const writeConfig = (file: string, text: string) => {
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, text);
};

export const inWorkspace = () => ({ sandbox: makeWorkspaceSandbox() });

export const makeCheckouts = (
  workspace: string,
  repos: readonly string[] = REPO_NAMES
) => {
  for (const repo of repos) {
    mkdirSync(path.join(workspace, repo, "dev"), { recursive: true });
    symlinkSync(
      path.join("..", "..", repo, "dev"),
      path.join(workspace, ".pacca", "checkouts", repo)
    );
  }
};

export type Env = Readonly<Record<string, string | null>>;

export interface Run {
  readonly cwd?: string;
  readonly env?: Env;
  readonly input?: string;
  readonly sandbox?: Sandbox;
}

export const dockerLog = ({ root }: Sandbox) => path.join(root, "docker.log");

export const gitLog = ({ root }: Sandbox) => path.join(root, "git.log");

export const installLog = ({ root }: Sandbox) => path.join(root, "install.log");

const keptSecret = (stdout: string, stderr: string) => {
  expect(`${stdout}${stderr}`).not.toContain(SECRET);
};

export const processOptions = ({
  cwd,
  env = {},
  sandbox = makeSandbox(),
}: Run) => ({
  cwd: cwd ?? sandbox.cwd,
  env: Object.fromEntries(
    Object.entries({
      GIT_CONFIG_COUNT: "1",
      GIT_CONFIG_GLOBAL: "/dev/null",
      GIT_CONFIG_KEY_0: `url.file://${inject("fixture")}/remotes/.insteadOf`,
      GIT_CONFIG_NOSYSTEM: "1",
      GIT_CONFIG_VALUE_0: "https://github.com/",
      HOME: sandbox.home,
      PACCA_GITHUB_ORG: TEST_ORG,
      PACCA_TEST_DOCKER_LOG: dockerLog(sandbox),
      PACCA_TEST_DOCKER_STATE: path.join(sandbox.root, "docker"),
      PACCA_TEST_GIT_LOG: gitLog(sandbox),
      PACCA_TEST_GIT_STATE: path.join(sandbox.root, "git"),
      PACCA_TEST_GIT_VERSION: GIT_VERSION,
      PACCA_TEST_INSTALL_LOG: installLog(sandbox),
      PACCA_TEST_INSTALL_STATE: path.join(sandbox.root, "install"),
      PACCA_TEST_REAL_GIT: REAL_GIT,
      PATH: [FIXTURE_BIN, process.env.PATH ?? ""].join(path.delimiter),
      XDG_CONFIG_HOME: sandbox.configHome,
      ...env,
    }).filter((entry): entry is [string, string] => entry[1] !== null)
  ),
});

export const pacca = (args: readonly string[], run: Run = {}) => {
  const { status, stderr, stdout } = spawnSync(
    process.execPath,
    [MAIN, ...args],
    { ...processOptions(run), encoding: "utf-8", input: run.input }
  );

  keptSecret(stdout, stderr);

  return { status, stderr, stdout };
};

const textOf = (stream: NodeJS.ReadableStream) => {
  const chunks: string[] = [];

  stream.setEncoding("utf-8");
  stream.on("data", (chunk: string) => {
    chunks.push(chunk);
  });

  return () => chunks.join("");
};

/**
 * Starts pacca without waiting for it, so that a test can signal it or close
 * its stdout. With `detached`, pacca leads a process group of its own, which a
 * test signals as a terminal's Ctrl-C would: pacca and its children at once.
 */
export const startPacca = (
  args: readonly string[],
  run: Run = {},
  { detached = false }: { readonly detached?: boolean } = {}
) => {
  const child = spawn(process.execPath, [MAIN, ...args], {
    ...processOptions(run),
    detached,
    stdio: ["ignore", "pipe", "pipe"],
  });

  onTestFinished(() => {
    if (child.exitCode === null && child.signalCode === null) {
      child.kill("SIGKILL");
    }
  });

  const stdout = textOf(child.stdout);
  const stderr = textOf(child.stderr);

  const finish = async () => {
    await once(child, "close");
    keptSecret(stdout(), stderr());

    return { status: child.exitCode, stderr: stderr(), stdout: stdout() };
  };

  return { child, finished: finish() };
};

export const paccaInBackground = async (
  args: readonly string[],
  run: Run = {}
) => await startPacca(args, run).finished;
