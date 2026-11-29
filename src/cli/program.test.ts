import { describe, expect, it } from "vite-plus/test";

import type { CommandName } from "../domain/commands.ts";
import { PaccaError } from "../domain/problems.ts";
import { COMMANDS } from "./commands.ts";
import type { Invocation } from "./commands.ts";
import { createProgram, prepare } from "./program.ts";

const SILENT = {
  colours: { stderr: false, stdout: false },
  stderr: { write: () => true },
  stdout: { write: () => true },
};

const invocationsOf = async (args: readonly string[]) => {
  const invocations: Invocation[] = [];

  await createProgram(SILENT, (invocation) => {
    invocations.push(invocation);
  }).parseAsync(args, { from: "user" });

  return invocations;
};

const runsOf = async (args: readonly string[]) => {
  const invocations = await invocationsOf(args);

  return invocations.map(({ command, globals }) => ({ command, globals }));
};

const problemsOf = async (
  args: readonly string[],
  env: Readonly<Record<string, string>> = {}
) => {
  const [invocation] = await invocationsOf(args);

  try {
    prepare(invocation ?? expect.unreachable(), env);
  } catch (error) {
    return error instanceof PaccaError ? error.problems : [error];
  }

  return [];
};

const ARGUMENTS: Readonly<Record<CommandName, readonly string[]>> = {
  compose: ["ps"],
  doctor: [],
  down: [],
  install: [],
  link: ["cortex-api", "dev"],
  logs: ["backend"],
  migrate: [],
  ps: [],
  setup: [],
  status: [],
  sync: [],
  up: [],
};

const TAKE_GLOBALS_ANYWHERE = Object.entries(ARGUMENTS)
  .filter(([command]) => command !== "compose")
  .map(([command, args]) => ({ args, command }));

describe("the example in each command's help", () => {
  it.each(
    Object.entries(COMMANDS).map(([command, { example }]) => ({
      command,
      example,
    }))
  )("$example runs $command", async ({ command, example }) => {
    const [, ...args] = example.split(" ");

    const runs = await runsOf(args);

    expect(runs.map((ran) => ran.command)).toStrictEqual([command]);
  });
});

describe("preparing a run", () => {
  it.each([
    { args: ["status", "cortx-api"] },
    { args: ["sync", "cortx-api"] },
    { args: ["install", "cortx-api"] },
    { args: ["install", "--remove", "cortx-api"] },
    { args: ["link", "cortx-api", "dev"] },
  ])("pacca $args stops on an unknown repository", async ({ args }) => {
    await expect(problemsOf(args)).resolves.toStrictEqual([
      { closest: "cortex-api", code: "PACCA_UNKNOWN_REPO", name: "cortx-api" },
    ]);
  });

  it("reports every bad argument, flag, and variable in one run", async () => {
    await expect(
      problemsOf(["sync", "xyzzy", "--jobs", "0", "--use", "cortx-api=dev"], {
        PACCA_BRANCH: "-x",
        PACCA_JOBS: "33",
        PACCA_SKIP_RUNNER_IMAGE: "yes",
      })
    ).resolves.toStrictEqual([
      { closest: null, code: "PACCA_UNKNOWN_REPO", name: "xyzzy" },
      {
        code: "PACCA_INVALID_SETTING",
        from: "variable",
        name: "PACCA_BRANCH",
        reason: { kind: "branch" },
        value: "-x",
      },
      {
        code: "PACCA_INVALID_SETTING",
        from: "flag",
        name: "--use",
        reason: { closest: "cortex-api", kind: "repo" },
        value: "cortx-api=dev",
      },
      {
        code: "PACCA_INVALID_SETTING",
        from: "variable",
        name: "PACCA_SKIP_RUNNER_IMAGE",
        reason: { kind: "zero-or-one" },
        value: "yes",
      },
      {
        code: "PACCA_INVALID_SETTING",
        from: "flag",
        name: "--jobs",
        reason: { kind: "jobs" },
        value: "0",
      },
      {
        code: "PACCA_INVALID_SETTING",
        from: "variable",
        name: "PACCA_JOBS",
        reason: { kind: "jobs" },
        value: "33",
      },
    ]);
  });

  it.each([{ args: ["doctor"] }, { args: ["setup", "--remove"] }])(
    "pacca $args runs with an invalid setting",
    async ({ args }) => {
      await expect(
        problemsOf(args, { PACCA_JOBS: "0" })
      ).resolves.toStrictEqual([]);
    }
  );

  it.each([
    { args: ["status"] },
    { args: ["setup"] },
    { args: ["up"] },
    { args: ["up", "--sync"] },
  ])("pacca $args stops on an invalid setting", async ({ args }) => {
    await expect(problemsOf(args, { PACCA_JOBS: "0" })).resolves.toHaveLength(
      1
    );
  });

  it.each([
    { args: ["sync", "--jobs", "0"] },
    { args: ["install", "--jobs", "0"] },
    { args: ["up", "--sync", "--jobs", "0"] },
  ])("pacca $args checks its --jobs", async ({ args }) => {
    await expect(problemsOf(args)).resolves.toStrictEqual([
      {
        code: "PACCA_INVALID_SETTING",
        from: "flag",
        name: "--jobs",
        reason: { kind: "jobs" },
        value: "0",
      },
    ]);
  });

  it.each([
    { args: ["sync", "--use", "cortex-api"] },
    { args: ["up", "--sync", "--use", "cortex-api"] },
  ])("pacca $args checks its --use", async ({ args }) => {
    await expect(problemsOf(args)).resolves.toStrictEqual([
      {
        code: "PACCA_INVALID_SETTING",
        from: "flag",
        name: "--use",
        reason: { kind: "pair" },
        value: "cortex-api",
      },
    ]);
  });

  it("checks setup's --branch and --fallback", async () => {
    await expect(
      problemsOf(["setup", "--branch", "a..b", "--fallback", "main"])
    ).resolves.toStrictEqual([
      {
        code: "PACCA_INVALID_SETTING",
        from: "flag",
        name: "--branch",
        reason: { kind: "branch" },
        value: "a..b",
      },
    ]);
  });
});

describe("global options", () => {
  it.each(TAKE_GLOBALS_ANYWHERE)(
    "$command takes them before its name and after it",
    async ({ args, command }) => {
      const globals = { json: true, quiet: true, workspace: "dir" };

      await expect(
        runsOf(["--json", "-q", "-C", "dir", command, ...args])
      ).resolves.toStrictEqual([{ command, globals }]);
      await expect(
        runsOf([command, ...args, "--json", "-q", "-C", "dir"])
      ).resolves.toStrictEqual([{ command, globals }]);
    }
  );

  it("compose takes them before its name", async () => {
    await expect(
      runsOf(["-q", "-C", "dir", "compose", "ps"])
    ).resolves.toStrictEqual([
      {
        command: "compose",
        globals: { json: false, quiet: true, workspace: "dir" },
      },
    ]);
  });

  it("are off when not given", async () => {
    await expect(runsOf(["status"])).resolves.toStrictEqual([
      {
        command: "status",
        globals: { json: false, quiet: false, workspace: null },
      },
    ]);
  });

  it("take the value after the name when given on both sides", async () => {
    await expect(
      runsOf(["-C", "before", "status", "-C", "after"])
    ).resolves.toStrictEqual([
      {
        command: "status",
        globals: { json: false, quiet: false, workspace: "after" },
      },
    ]);
  });
});
