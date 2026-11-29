import { spawnSync } from "node:child_process";

import { describe, expect, it } from "vite-plus/test";

import pkg from "../../package.json" with { type: "json" };

const pacca = (args: readonly string[]) => {
  const { status, stderr, stdout } = spawnSync(
    process.execPath,
    ["src/main.ts", ...args],
    { encoding: "utf-8", env: { PATH: process.env.PATH } }
  );

  return { status, stderr, stdout };
};

const TOP_LEVEL_FIX = "run `pacca --help` to see the commands and options";

const usageEnvelope = (name: string | null, message: string, fix: string) =>
  `${JSON.stringify({
    schemaVersion: 1,
    command: name,
    ok: false,
    errors: [{ code: "PACCA_USAGE", message, fix }],
  })}\n`;

describe("--json", () => {
  it.each([
    {
      args: ["--json", "bogus"],
      command: "bogus",
      fix: TOP_LEVEL_FIX,
      message: "unknown command 'bogus'",
    },
    {
      args: ["bogus", "--json"],
      command: "bogus",
      fix: TOP_LEVEL_FIX,
      message: "unknown command 'bogus'",
    },
    {
      args: ["--json", "--bogus"],
      command: null,
      fix: TOP_LEVEL_FIX,
      message: "unknown option '--bogus'",
    },
    {
      args: ["ps", "--bogus", "--json"],
      command: "ps",
      fix: "run `pacca ps --help` to see how to use it",
      message: "unknown option '--bogus'",
    },
    {
      args: ["--json", "compose"],
      command: "compose",
      fix: "run `pacca compose --help` to see how to use it",
      message:
        "option '--json' does not work with `compose`, which prints docker compose's own output",
    },
  ])(
    "pacca $args answers a usage error with one envelope on stdout and the error on stderr",
    ({ args, command, fix, message }) => {
      const { status, stderr, stdout } = pacca(args);

      expect({ status, stdout }).toStrictEqual({
        status: 2,
        stdout: usageEnvelope(command, message, fix),
      });
      expect(stderr).toContain(`[PACCA_USAGE] ${message}\n`);
    }
  );

  it("answers no command with an envelope on stdout and the help on stderr", () => {
    expect(pacca(["--json"])).toStrictEqual({
      status: 2,
      stderr: pacca(["--help"]).stdout,
      stdout: usageEnvelope(null, "no command given", TOP_LEVEL_FIX),
    });
  });

  it.each([
    { args: ["--version", "--json"], command: null },
    { args: ["--json", "--version"], command: null },
    { args: ["status", "--version", "--json"], command: "status" },
  ])(
    "pacca $args prints the version as an envelope",
    ({ args, command: name }) => {
      expect(pacca(args)).toStrictEqual({
        status: 0,
        stderr: "",
        stdout: `${JSON.stringify({
          schemaVersion: 1,
          command: name,
          ok: true,
          result: { version: pkg.version },
        })}\n`,
      });
    }
  );
});

describe("help", () => {
  it.each([
    { args: ["help"] },
    { args: ["help", "--json"] },
    { args: ["--json", "help"] },
    { args: ["--json", "--help"] },
  ])("pacca $args prints the top-level help as text on stdout", ({ args }) => {
    expect(pacca(args)).toStrictEqual({
      status: 0,
      stderr: "",
      stdout: pacca(["--help"]).stdout,
    });
  });

  it.each([
    { args: ["help", "status"] },
    { args: ["help", "status", "--json"] },
    { args: ["status", "--help", "--json"] },
  ])("pacca $args prints the help for status as text on stdout", ({ args }) => {
    expect(pacca(args)).toStrictEqual({
      status: 0,
      stderr: "",
      stdout: pacca(["status", "--help"]).stdout,
    });
  });
});
