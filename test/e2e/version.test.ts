import { spawnSync } from "node:child_process";

import { describe, expect, it } from "vite-plus/test";

import pkg from "../../package.json" with { type: "json" };

describe("pacca --version", () => {
  it("prints the version from a process", () => {
    const { stdout } = spawnSync(
      process.execPath,
      ["src/main.ts", "--version"],
      {
        encoding: "utf-8",
      }
    );

    expect(stdout).toBe(`${pkg.version}\n`);
  });
});
