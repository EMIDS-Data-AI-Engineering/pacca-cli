import { describe, expect, it } from "vite-plus/test";

import { pacca } from "./pacca.ts";

const DOCS = new URL("../../docs/diagnostics.md", import.meta.url).href;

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
    { args: ["--bogus"], command: "ps", detail: "unknown option '--bogus'" },
    { args: ["extra"], command: "ps", detail: "unexpected argument 'extra'" },
    {
      args: ["extra", "more"],
      command: "ps",
      detail: "unexpected arguments 'extra' and 'more'",
    },
    {
      args: [],
      command: "logs",
      detail: "missing required argument 'service-or-repo'",
    },
    {
      args: ["cortex-api"],
      command: "link",
      detail: "missing required argument 'branch'",
    },
    {
      args: ["--remove", "--jobs", "2"],
      command: "install",
      detail: "option '--jobs <n>' cannot be used with option '--remove'",
    },
    {
      args: ["--use", "cortex-api=dev"],
      command: "up",
      detail:
        "option '--use <repo=branch>' cannot be used without option '--sync'",
    },
    {
      args: ["--jobs", "2"],
      command: "up",
      detail: "option '--jobs <n>' cannot be used without option '--sync'",
    },
    {
      args: ["--remove", "--branch", "dev"],
      command: "setup",
      detail:
        "option '--remove' cannot be used with option '--branch <branch>'",
    },
  ])(
    "pacca $command $args exits 2 and points at the command's help",
    ({ args, command, detail }) => {
      expect(pacca([command, ...args])).toStrictEqual(
        usageError(
          detail,
          `run \`pacca ${command} --help\` to see how to use it`
        )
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
