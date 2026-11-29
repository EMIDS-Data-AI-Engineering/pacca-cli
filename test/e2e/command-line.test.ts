import { spawnSync } from "node:child_process";

import { describe, expect, it } from "vite-plus/test";

const DOCS = new URL("../../docs/diagnostics.md", import.meta.url).href;

const pacca = (args: readonly string[]) => {
  const { status, stderr, stdout } = spawnSync(
    process.execPath,
    ["src/main.ts", ...args],
    { encoding: "utf-8", env: { PATH: process.env.PATH } }
  );

  return { status, stderr, stdout };
};

const TOP_LEVEL_FIX = "run `pacca --help` to see the commands and options";

const usageError = (detail: string, fix: string) => ({
  status: 2,
  stderr: [
    `[PACCA_USAGE] ${detail}`,
    `├▶ fix: ${fix}`,
    `╰▶ see: ${DOCS}#pacca_usage`,
    "",
  ].join("\n"),
  stdout: "",
});

describe("usage errors", () => {
  it.each([
    { args: ["--bogus"], detail: "unknown option '--bogus'" },
    { args: ["-V"], detail: "unknown option '-V'" },
    { args: ["bogus"], detail: "unknown command 'bogus'" },
    { args: ["-q", "bogus", "status"], detail: "unknown command 'bogus'" },
    { args: ["help", "bogus"], detail: "unknown command 'bogus'" },
    {
      args: ["-C"],
      detail: "option '-C, --workspace <dir>' argument missing",
    },
  ])(
    "pacca $args exits 2 and points at the top-level help",
    ({ args, detail }) => {
      expect(pacca(args)).toStrictEqual(usageError(detail, TOP_LEVEL_FIX));
    }
  );

  it.each([
    { args: ["ps", "--bogus"], detail: "unknown option '--bogus'" },
    { args: ["ps", "extra"], detail: "unexpected argument 'extra'" },
    {
      args: ["ps", "extra", "more"],
      detail: "unexpected arguments 'extra' and 'more'",
    },
  ])(
    "pacca $args exits 2 and points at the command's help",
    ({ args, detail }) => {
      expect(pacca(args)).toStrictEqual(
        usageError(detail, "run `pacca ps --help` to see how to use it")
      );
    }
  );

  it("no command prints the help on stderr and exits 2", () => {
    const help = pacca(["--help"]);

    expect(pacca([])).toStrictEqual({
      status: 2,
      stderr: help.stdout,
      stdout: "",
    });
    expect(help.stdout).toMatch(/^Usage: pacca /u);
  });
});
