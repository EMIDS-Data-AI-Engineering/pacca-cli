import { describe, expect, it } from "vite-plus/test";

import { COMMANDS } from "./commands.ts";
import type { CommandName, Globals } from "./commands.ts";
import { createProgram } from "./program.ts";

const SILENT = {
  colours: { stderr: false, stdout: false },
  stderr: { write: () => true },
  stdout: { write: () => true },
};

const runsOf = async (args: readonly string[]) => {
  const runs: { command: CommandName; globals: Globals }[] = [];

  await createProgram(SILENT, (command, globals) => {
    runs.push({ command, globals });
  }).parseAsync(args, { from: "user" });

  return runs;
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
