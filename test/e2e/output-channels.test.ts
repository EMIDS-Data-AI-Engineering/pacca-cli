import { spawn } from "node:child_process";
import { once } from "node:events";
import { text } from "node:stream/consumers";

import { describe, expect, it } from "vite-plus/test";

import { MAIN, processOptions } from "../support/helpers.ts";

describe("output channels", () => {
  it("exits 141 and prints nothing when stdout's reader goes away", async () => {
    const child = spawn(process.execPath, [MAIN, "--version"], {
      ...processOptions({}),
      stdio: ["ignore", "pipe", "pipe"],
    });

    child.stdout.destroy();

    const [stderr] = await Promise.all([
      text(child.stderr),
      once(child, "close"),
    ]);

    expect({ status: child.exitCode, stderr }).toStrictEqual({
      status: 141,
      stderr: "",
    });
  });

  it("keeps going when stderr's reader goes away", async () => {
    const child = spawn(process.execPath, [MAIN, "--bogus"], {
      ...processOptions({}),
      stdio: ["ignore", "ignore", "pipe"],
    });

    child.stderr.destroy();
    await once(child, "close");

    expect(child.exitCode).toBe(2);
  });
});
