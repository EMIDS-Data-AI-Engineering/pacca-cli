import { existsSync, readFileSync } from "node:fs";
import path from "node:path";

import { expect, onTestFinished, vi } from "vite-plus/test";

import type { Sandbox } from "./helpers.ts";

export const STOPPING =
  "Stopping git and docker. Press Ctrl-C again to exit at once.\n";

export const WAITING = { interval: 20, timeout: 10_000 };

type Stub = "docker" | "git" | "install";

/** A file the stub writes in its state directory, or "" while it has not. */
export const readState = ({ root }: Sandbox, stub: Stub, name: string) => {
  const file = path.join(root, stub, name);

  return existsSync(file) ? readFileSync(file, "utf-8") : "";
};

export const isRunning = (pid: number) => {
  try {
    process.kill(pid, 0);

    return true;
  } catch (error) {
    if (error instanceof Error && "code" in error && error.code === "ESRCH") {
      return false;
    }

    throw error;
  }
};

/**
 * Waits for the stub's napping call to set its traps, and gives its pid. The
 * call is killed after the test if it still runs.
 */
export const napping = async (sandbox: Sandbox, stub: Stub) => {
  const pid = await vi.waitFor(() => {
    const text = readState(sandbox, stub, "napping");

    expect(text).toMatch(/^\d+\n$/u);

    return Number(text);
  }, WAITING);

  onTestFinished(() => {
    if (isRunning(pid)) {
      process.kill(pid, "SIGKILL");
    }
  });

  return pid;
};
