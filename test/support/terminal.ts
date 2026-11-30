import { spawnSync } from "node:child_process";

import { MAIN, processOptions } from "./helpers.ts";
import type { Run } from "./helpers.ts";
import { PYTHON3 } from "./programs.ts";

const IN_A_PTY =
  "import os, pty, sys; sys.exit(os.waitstatus_to_exitcode(pty.spawn(sys.argv[1:])))";

export const paccaAtTerminal = (args: readonly string[], run: Run = {}) => {
  const { status, stdout } = spawnSync(
    PYTHON3,
    ["-c", IN_A_PTY, process.execPath, MAIN, ...args],
    { ...processOptions(run), encoding: "utf-8" }
  );

  return { status, output: stdout.replaceAll("\r\n", "\n") };
};
