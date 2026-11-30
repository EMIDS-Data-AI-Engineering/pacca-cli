import { spawnSync } from "node:child_process";
import {
  accessSync,
  chmodSync,
  constants,
  mkdirSync,
  mkdtempSync,
  realpathSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { onTestFinished } from "vite-plus/test";

export const MAIN = fileURLToPath(
  new URL("../../src/main.ts", import.meta.url)
);

const DOCS = new URL("../../docs/diagnostics.md", import.meta.url).href;

export const FIXTURE_BIN = fileURLToPath(
  new URL("../fixture/bin", import.meta.url)
);

export const GIT_VERSION = "2.50.1";

const isExecutableFile = (file: string) => {
  try {
    accessSync(file, constants.X_OK);
  } catch {
    return false;
  }

  return statSync(file).isFile();
};

const REAL_GIT =
  (process.env.PATH ?? "")
    .split(path.delimiter)
    .filter((dir) => dir !== "" && dir !== FIXTURE_BIN)
    .map((dir) => path.join(dir, "git"))
    .find((file) => isExecutableFile(file)) ?? "git";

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

export const writeConfig = (file: string, text: string) => {
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, text);
};

export const inWorkspace = () => ({ sandbox: makeWorkspaceSandbox() });

export const REPO_NAMES = [
  "pacca-control-plane",
  "pacca-infrastructure",
  "pacca-cortex-api",
  "pacca-cortex-ui",
  "pacca-synapse-api",
  "pacca-synapse-ui",
  "pacca-connector-work-items",
  "pacca-connector-code",
  "pacca-connector-notifications",
  "pacca-connector-inference",
  "pacca-requirements",
  "pacca-container-orchestrator",
  "pacca-agent-runner",
] as const;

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
  readonly sandbox?: Sandbox;
}

export const processOptions = ({
  cwd,
  env = {},
  sandbox = makeSandbox(),
}: Run) => ({
  cwd: cwd ?? sandbox.cwd,
  env: Object.fromEntries(
    Object.entries({
      HOME: sandbox.home,
      PACCA_TEST_GIT_VERSION: GIT_VERSION,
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
    { ...processOptions(run), encoding: "utf-8" }
  );

  return { status, stderr, stdout };
};
