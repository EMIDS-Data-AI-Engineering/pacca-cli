import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { onTestFinished } from "vite-plus/test";

export const MAIN = fileURLToPath(
  new URL("../../src/main.ts", import.meta.url)
);

const DOCS = new URL("../../docs/diagnostics.md", import.meta.url).href;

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
    configFile: path.join(dirs.configHome, "pacca", "config.json"),
  };
};

export type Sandbox = ReturnType<typeof makeSandbox>;

export const makeWorkspaceSandbox = () => {
  const sandbox = makeSandbox();

  mkdirSync(path.join(sandbox.cwd, ".pacca", "checkouts"), { recursive: true });

  return sandbox;
};

export const inWorkspace = () => ({ sandbox: makeWorkspaceSandbox() });

export type Env = Readonly<Record<string, string | null>>;

export interface Run {
  readonly env?: Env;
  readonly sandbox?: Sandbox;
}

export const processOptions = ({ env = {}, sandbox = makeSandbox() }: Run) => ({
  cwd: sandbox.cwd,
  env: Object.fromEntries(
    Object.entries({
      HOME: sandbox.home,
      PATH: process.env.PATH ?? null,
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
