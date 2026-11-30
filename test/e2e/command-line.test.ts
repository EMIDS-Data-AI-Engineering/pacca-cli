import { readdirSync } from "node:fs";

import { describe, expect, it } from "vite-plus/test";

import {
  inWorkspace,
  makeWorkspaceSandbox,
  pacca,
  problemText,
} from "../support/helpers.ts";

const TOP_LEVEL_FIX = "run `pacca --help` to see the commands and options";

const REPO_LIST =
  "repositories are control-plane, infrastructure, cortex-api, cortex-ui, synapse-api, synapse-ui, connector-work-items, connector-code, connector-notifications, connector-inference, requirements, container-orchestrator, and agent-runner, each with or without 'pacca-'";

const usageError = (detail: string, fix: string) => ({
  status: 2,
  stderr: problemText("PACCA_USAGE", detail, fix),
  stdout: "",
});

describe("usage errors", () => {
  it.each([
    { args: ["--bogus"], detail: "unknown option '--bogus'" },
    { args: ["-V"], detail: "unknown option '-V'" },
    {
      args: ["-C"],
      detail: "option '-C, --workspace <dir>' argument missing",
    },
    {
      args: ["-C", "", "status"],
      detail:
        "option '-C, --workspace <dir>' argument '' is invalid. It must name a directory",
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
      args: ["backend", "--tail", "all"],
      command: "logs",
      detail:
        "option '--tail <n>' argument 'all' is invalid. It must be a whole number, 0 or more",
    },
    {
      args: ["cortex-api"],
      command: "link",
      detail: "missing required argument 'branch'",
    },
    {
      args: ["cortex-api", "--", "-x"],
      command: "link",
      detail:
        "command-argument value '-x' is invalid for argument 'branch'. It must be a valid branch name",
    },
    {
      args: ["cortex-api", "a..b"],
      command: "link",
      detail:
        "command-argument value 'a..b' is invalid for argument 'branch'. It must be a valid branch name",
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

  it.each([
    {
      args: ["statsu"],
      fix: "did you mean 'status'? `pacca --help` lists every command",
    },
    {
      args: ["-q", "statsu", "status"],
      fix: "did you mean 'status'? `pacca --help` lists every command",
    },
    {
      args: ["help", "statsu"],
      fix: "did you mean 'status'? `pacca --help` lists every command",
    },
    { args: ["xyzzy"], fix: "`pacca --help` lists every command" },
  ])(
    "pacca $args exits 2 and suggests the closest command",
    ({ args, fix }) => {
      const typed = args.find((arg) => arg !== "-q" && arg !== "help");

      expect(pacca(args)).toStrictEqual({
        status: 2,
        stderr: problemText(
          "PACCA_UNKNOWN_COMMAND",
          `unknown command '${String(typed)}'`,
          fix
        ),
        stdout: "",
      });
    }
  );

  it.each([
    {
      fix: `did you mean 'cortex-api'? The ${REPO_LIST}`,
      typed: "cortx-api",
    },
    {
      fix: `did you mean 'pacca-synapse-ui'? The ${REPO_LIST}`,
      typed: "pacca-synapse-uii",
    },
    { fix: `the ${REPO_LIST}`, typed: "xyzzy" },
  ])(
    "pacca status $typed exits 2, suggests the closest repository, and lists them all",
    ({ fix, typed }) => {
      expect(pacca(["status", typed], inWorkspace())).toStrictEqual({
        status: 2,
        stderr: problemText(
          "PACCA_UNKNOWN_REPO",
          `unknown repository '${typed}'`,
          fix
        ),
        stdout: "",
      });
    }
  );

  it.each([
    { args: ["sync", "cortx-api"] },
    { args: ["install", "cortx-api"] },
    { args: ["link", "cortx-api", "dev"] },
    { args: ["up", "--sync", "--use", "cortx-api=dev"] },
  ])("pacca $args in a workspace exits 2 and creates nothing", ({ args }) => {
    const sandbox = makeWorkspaceSandbox();

    const files = () =>
      [sandbox.cwd, sandbox.home, sandbox.configHome].flatMap((dir) =>
        readdirSync(dir, { encoding: "utf-8", recursive: true })
      );

    const before = files();
    const { status } = pacca(args, { sandbox });

    expect({ files: files(), status }).toStrictEqual({
      files: before,
      status: 2,
    });
  });

  it("refuses an empty -C after the command too", () => {
    expect(pacca(["sync", "-C", ""], inWorkspace())).toStrictEqual(
      usageError(
        "option '-C, --workspace <dir>' argument '' is invalid. It must name a directory",
        "run `pacca sync --help` to see how to use it"
      )
    );
  });

  it("refuses a --use for a repository sync was not given, and ignores a PACCA_USE pair for one", () => {
    const sandbox = makeWorkspaceSandbox();

    const { status, stderr } = pacca(
      ["sync", "cortex-api", "--use", "cortex-ui=feature/x"],
      { sandbox, env: { PACCA_USE: "synapse-ui=feature/y" } }
    );

    expect({ status, stderr }).toStrictEqual({
      status: 2,
      stderr: problemText(
        "PACCA_INVALID_SETTING",
        "--use 'cortex-ui=feature/x' is for pacca-cortex-ui, which is not among the repositories named",
        "name pacca-cortex-ui as well, or leave out that --use"
      ),
    });
  });

  it("names every unknown repository in one run", () => {
    const { status, stderr } = pacca(
      ["status", "cortx-api", "xyzzy"],
      inWorkspace()
    );

    expect({
      status,
      whys: stderr.split("\n").filter((line) => line.startsWith("[")),
    }).toStrictEqual({
      status: 2,
      whys: [
        "[PACCA_UNKNOWN_REPO] unknown repository 'cortx-api'",
        "[PACCA_UNKNOWN_REPO] unknown repository 'xyzzy'",
      ],
    });
  });

  it("reports every bad setting in one run, before the command runs", () => {
    const env = { PACCA_JOBS: "0", PACCA_USE: "cortx-api=dev" };

    const text = pacca(["status"], { env, ...inWorkspace() });

    const json = pacca(["--json", "status"], { env, ...inWorkspace() });

    expect({
      json: json.stdout,
      status: [text.status, json.status],
      whys: text.stderr.split("\n").filter((line) => line.startsWith("[")),
    }).toStrictEqual({
      json: `${JSON.stringify({
        schemaVersion: 1,
        command: "status",
        ok: false,
        errors: [
          {
            code: "PACCA_INVALID_SETTING",
            message:
              "variable PACCA_USE 'cortx-api=dev' names no repository pacca knows",
            fix: `did you mean 'cortex-api'? The ${REPO_LIST}`,
          },
          {
            code: "PACCA_INVALID_SETTING",
            message:
              "variable PACCA_JOBS '0' is not a whole number from 1 to 32",
            fix: "set PACCA_JOBS to a whole number from 1 to 32, or unset it",
          },
        ],
      })}\n`,
      status: [2, 2],
      whys: [
        "[PACCA_INVALID_SETTING] variable PACCA_USE 'cortx-api=dev' names no repository pacca knows",
        "[PACCA_INVALID_SETTING] variable PACCA_JOBS '0' is not a whole number from 1 to 32",
      ],
    });
  });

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
