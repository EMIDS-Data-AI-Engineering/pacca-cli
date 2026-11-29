import { spawnSync } from "node:child_process";

export const pacca = (
  args: readonly string[],
  env: Readonly<Record<string, string>> = {}
) => {
  const { status, stderr, stdout } = spawnSync(
    process.execPath,
    ["src/main.ts", ...args],
    { encoding: "utf-8", env: { PATH: process.env.PATH, ...env } }
  );

  return { status, stderr, stdout };
};
