import { describe, expect, it } from "vite-plus/test";

import pkg from "../../package.json" with { type: "json" };
import { inWorkspace, pacca } from "../support/helpers.ts";

const TOP_LEVEL_FIX = "run `pacca --help` to see the commands and options";

const usageEnvelope = (
  name: string | null,
  message: string,
  fix: string,
  code = "PACCA_USAGE"
) =>
  `${JSON.stringify({
    schemaVersion: 1,
    command: name,
    ok: false,
    errors: [{ code, message, fix }],
  })}\n`;

const UNKNOWN_COMMAND_FIX =
  "did you mean 'status'? `pacca --help` lists every command";

describe("--json", () => {
  it.each([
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
      args: ["--json", "compose", "ps"],
      command: "compose",
      fix: "run `pacca compose --help` to see how to use it",
      message:
        "option '--json' does not work with `compose`, which prints docker compose's own output",
    },
    {
      args: ["logs", "backend", "--follow", "--json"],
      command: "logs",
      fix: "run `pacca logs --help` to see how to use it",
      message: "option '--follow' cannot be used with option '--json'",
    },
    {
      args: ["--json", "logs", "backend", "--follow"],
      command: "logs",
      fix: "run `pacca logs --help` to see how to use it",
      message: "option '--follow' cannot be used with option '--json'",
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

  it.each([
    { args: ["--json", "statsu"] },
    { args: ["statsu", "--json"] },
    { args: ["--json", "help", "statsu"] },
  ])("pacca $args answers an unknown command with one envelope", ({ args }) => {
    expect(pacca(args).stdout).toBe(
      usageEnvelope(
        args.includes("help") ? "help" : "statsu",
        "unknown command 'statsu'",
        UNKNOWN_COMMAND_FIX,
        "PACCA_UNKNOWN_COMMAND"
      )
    );
  });

  it("answers every unknown repository in one envelope", () => {
    const { status, stdout } = pacca(
      ["--json", "status", "cortx-api", "xyzzy"],
      inWorkspace()
    );

    const envelope: unknown = JSON.parse(stdout);

    expect({ envelope, status }).toMatchObject({
      envelope: {
        command: "status",
        errors: [
          {
            code: "PACCA_UNKNOWN_REPO",
            message: "unknown repository 'cortx-api'",
          },
          { code: "PACCA_UNKNOWN_REPO", message: "unknown repository 'xyzzy'" },
        ],
        ok: false,
      },
      status: 2,
    });
  });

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
