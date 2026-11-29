import { spawnSync } from "node:child_process";

import { describe, expect, it } from "vite-plus/test";

import pkg from "../../package.json" with { type: "json" };

describe("pacca --version", () => {
  it("prints the version from a process", () => {
    const { status, stderr, stdout } = spawnSync(
      process.execPath,
      ["src/main.ts", "--version"],
      {
        encoding: "utf-8",
      }
    );

    expect({ status, stderr, stdout }).toStrictEqual({
      status: 0,
      stderr: "",
      stdout: `${pkg.version}\n`,
    });
  });
});
