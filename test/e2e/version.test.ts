import { spawnSync } from "node:child_process";

import { describe, expect, it } from "vite-plus/test";

import pkg from "../../package.json" with { type: "json" };

describe("pacca --version", () => {
  it.each([{ args: ["--version"] }, { args: ["status", "--version"] }])(
    "pacca $args prints the version",
    ({ args }) => {
      const { status, stderr, stdout } = spawnSync(
        process.execPath,
        ["src/main.ts", ...args],
        {
          encoding: "utf-8",
        }
      );

      expect({ status, stderr, stdout }).toStrictEqual({
        status: 0,
        stderr: "",
        stdout: `${pkg.version}\n`,
      });
    }
  );
});
