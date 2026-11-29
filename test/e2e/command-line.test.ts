import { spawnSync } from "node:child_process";

import { describe, expect, it } from "vite-plus/test";

const DOCS = new URL("../../docs/diagnostics.md", import.meta.url).href;

const pacca = (args: readonly string[]) =>
  spawnSync(process.execPath, ["src/main.ts", ...args], {
    encoding: "utf-8",
    env: { PATH: process.env.PATH },
  });

describe("usage errors", () => {
  it("exit 2 with the error on stderr and nothing on stdout", () => {
    const { status, stderr, stdout } = pacca(["--bogus"]);

    expect({ status, stderr, stdout }).toStrictEqual({
      status: 2,
      stderr: [
        "[PACCA_USAGE] unknown option '--bogus'",
        "├▶ fix: run `pacca --help` to see the commands and options",
        `╰▶ see: ${DOCS}#pacca_usage`,
        "",
      ].join("\n"),
      stdout: "",
    });
  });
});
