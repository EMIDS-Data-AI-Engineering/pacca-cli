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

const TAKE_GLOBALS_ANYWHERE = COMMANDS.map(({ name }) => name).filter(
  (name) => name !== "compose"
);

describe("global options", () => {
  it.each(TAKE_GLOBALS_ANYWHERE)(
    "%s takes them before its name and after it",
    async (command) => {
      const globals = { json: true, quiet: true, workspace: "dir" };

      await expect(
        runsOf(["--json", "-q", "-C", "dir", command])
      ).resolves.toStrictEqual([{ command, globals }]);
      await expect(
        runsOf([command, "--json", "-q", "-C", "dir"])
      ).resolves.toStrictEqual([{ command, globals }]);
    }
  );

  it("compose takes them before its name", async () => {
    await expect(runsOf(["-q", "-C", "dir", "compose"])).resolves.toStrictEqual(
      [
        {
          command: "compose",
          globals: { json: false, quiet: true, workspace: "dir" },
        },
      ]
    );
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
