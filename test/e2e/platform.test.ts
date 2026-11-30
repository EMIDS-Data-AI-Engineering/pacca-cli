import { readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vite-plus/test";

import pkg from "../../package.json" with { type: "json" };
import {
  makeWorkspaceSandbox,
  pacca,
  problemText,
} from "../support/helpers.ts";

const AS_WINDOWS = {
  NODE_OPTIONS: `--import=${fileURLToPath(new URL("../support/as-windows.ts", import.meta.url))}`,
};

const WHY = "pacca runs on macOS and Linux, not on Windows itself";

const FIX = "run pacca inside WSL 2";

describe("pacca on Windows", () => {
  it("refuses every command before it reads or changes anything", () => {
    const sandbox = makeWorkspaceSandbox();
    const before = readdirSync(sandbox.cwd);

    expect({
      after: readdirSync(sandbox.cwd),
      run: pacca(["sync"], { sandbox, env: AS_WINDOWS }),
      config: readdirSync(sandbox.configHome),
    }).toStrictEqual({
      after: before,
      config: [],
      run: {
        status: 1,
        stderr: problemText("PACCA_UNSUPPORTED_PLATFORM", WHY, FIX),
        stdout: "",
      },
    });
  });

  it("answers --json with the error in the envelope", () => {
    const run = pacca(["--json", "doctor"], { env: AS_WINDOWS });
    const envelope: unknown = JSON.parse(run.stdout);

    expect({ envelope, status: run.status }).toStrictEqual({
      envelope: {
        command: "doctor",
        errors: [
          { code: "PACCA_UNSUPPORTED_PLATFORM", fix: FIX, message: WHY },
        ],
        ok: false,
        schemaVersion: 1,
      },
      status: 1,
    });
  });

  it("still prints the help and the version", () => {
    const help = pacca(["status", "--help"], { env: AS_WINDOWS });

    expect({
      help: { status: help.status, usage: help.stdout.split("\n")[0] },
      version: pacca(["--version"], { env: AS_WINDOWS }),
    }).toStrictEqual({
      help: { status: 0, usage: "Usage: pacca status [options] [repo...]" },
      version: { status: 0, stderr: "", stdout: `${pkg.version}\n` },
    });
  });
});
