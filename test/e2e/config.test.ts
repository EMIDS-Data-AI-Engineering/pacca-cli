import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vite-plus/test";

import {
  makeWorkspaceSandbox,
  pacca,
  problemText,
} from "../support/helpers.ts";

const FIX = "fix it, or delete it and run `pacca setup` again";

const writeConfig = (file: string, text: string) => {
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, text);
};

const brokenConfig = () => {
  const sandbox = makeWorkspaceSandbox();

  writeConfig(
    sandbox.configFile,
    JSON.stringify({ branch: "a..b", colour: "red", workspace: "relative/dir" })
  );

  return sandbox;
};

const firstLines = (stderr: string) =>
  stderr.split("\n").filter((line) => line.startsWith("["));

describe("the config file", () => {
  it("stops a command, naming the file, each key, and each value", () => {
    const sandbox = brokenConfig();
    const file = `config file '${sandbox.configFile}'`;

    expect(pacca(["status"], { sandbox })).toStrictEqual({
      status: 2,
      stderr: [
        problemText(
          "PACCA_INVALID_CONFIG",
          `${file} has branch "a..b", which is not a valid branch name`,
          FIX
        ),
        problemText(
          "PACCA_INVALID_CONFIG",
          `${file} has workspace "relative/dir", which is not an absolute path`,
          FIX
        ),
        problemText(
          "PACCA_INVALID_CONFIG",
          `${file} has an unknown key 'colour', set to "red"`,
          FIX
        ),
      ].join(""),
      stdout: "",
    });
  });

  it("is reported in the JSON envelope with the settings, after them", () => {
    const sandbox = brokenConfig();

    const { status, stdout } = pacca(["--json", "status"], {
      env: { PACCA_JOBS: "0" },
      sandbox,
    });

    const envelope: unknown = JSON.parse(stdout);

    expect({ envelope, status }).toStrictEqual({
      envelope: {
        command: "status",
        errors: [
          {
            code: "PACCA_INVALID_SETTING",
            fix: "set PACCA_JOBS to a whole number from 1 to 32, or unset it",
            message:
              "variable PACCA_JOBS '0' is not a whole number from 1 to 32",
          },
          ...[
            `has branch "a..b", which is not a valid branch name`,
            `has workspace "relative/dir", which is not an absolute path`,
            `has an unknown key 'colour', set to "red"`,
          ].map((why) => ({
            code: "PACCA_INVALID_CONFIG",
            fix: FIX,
            message: `config file '${sandbox.configFile}' ${why}`,
          })),
        ],
        ok: false,
        schemaVersion: 1,
      },
      status: 2,
    });
  });

  it.each([
    { args: ["--version"] },
    { args: ["--help"] },
    { args: ["help", "status"] },
    { args: ["status", "--help"] },
  ])("is not read by pacca $args", ({ args }) => {
    const sandbox = brokenConfig();

    expect(pacca(args, { sandbox }).status).toBe(0);
  });

  it("names a file that is not JSON, with the parser's error", () => {
    const sandbox = makeWorkspaceSandbox();

    writeConfig(sandbox.configFile, '{"branch": "dev",}');

    const { status, stderr } = pacca(["status"], { sandbox });

    expect({
      causes: stderr
        .split("\n")
        .filter((line) => line.startsWith("caused by: "))
        .map((line) => line.split(":", 2).join(":")),
      whys: firstLines(stderr),
      status,
    }).toStrictEqual({
      causes: ["caused by: SyntaxError"],
      status: 2,
      whys: [
        `[PACCA_INVALID_CONFIG] config file '${sandbox.configFile}' is not JSON`,
      ],
    });
  });

  it("names a file that cannot be read, with the reason", () => {
    const sandbox = makeWorkspaceSandbox();

    mkdirSync(sandbox.configFile, { recursive: true });

    const { status, stderr } = pacca(["status"], { sandbox });

    expect({
      causes: stderr
        .split("\n")
        .filter((line) => line.startsWith("caused by: ")),
      whys: firstLines(stderr),
      status,
    }).toStrictEqual({
      causes: [
        `caused by: Error: EISDIR: illegal operation on a directory, read '${sandbox.configFile}'`,
      ],
      status: 2,
      whys: [
        `[PACCA_INVALID_CONFIG] config file '${sandbox.configFile}' cannot be read`,
      ],
    });
  });

  it.each([
    { env: {}, given: "an absolute path", where: "XDG_CONFIG_HOME" },
    {
      env: { XDG_CONFIG_HOME: "config" },
      given: "relative",
      where: "~/.config",
    },
    { env: { XDG_CONFIG_HOME: "" }, given: "empty", where: "~/.config" },
    { env: { XDG_CONFIG_HOME: null }, given: "unset", where: "~/.config" },
  ] as const)(
    "is read from $where when XDG_CONFIG_HOME is $given",
    ({ env, where }) => {
      const sandbox = makeWorkspaceSandbox();

      const files = {
        XDG_CONFIG_HOME: sandbox.configFile,
        "~/.config": path.join(sandbox.home, ".config", "pacca", "config.json"),
      };

      for (const file of Object.values(files)) {
        writeConfig(file, "[]");
      }

      expect(
        firstLines(pacca(["status"], { env, sandbox }).stderr)
      ).toStrictEqual([
        `[PACCA_INVALID_CONFIG] config file '${files[where]}' holds [], not an object`,
      ]);
    }
  );
});
