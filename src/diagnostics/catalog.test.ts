import { describe, expect, it } from "vite-plus/test";

import { createCatalog, ENTRIES, toDiagnostic } from "./catalog.ts";

const catalog = createCatalog();

const breaksVoice = (text: string) =>
  /^\p{Lu}/u.test(text) || text.endsWith(".");

describe("catalog", () => {
  it.each(Object.values(ENTRIES))(
    "$example.code: why and fix start in lower case, with no full stop",
    ({ example }) => {
      const { fix = "", message } = toDiagnostic(catalog, example);

      expect([message, fix].filter(breaksVoice)).toStrictEqual([]);
    }
  );
});

describe("PACCA_GIT_FAILED", () => {
  const { example } = ENTRIES.PACCA_GIT_FAILED;
  const at = "in '/home/you/pacca/pacca-cortex-api/dev'";

  it.each([
    {
      change: { exit: null, signal: "SIGKILL" },
      message: `pacca-cortex-api: \`git status --porcelain=v2 --branch -z\` ${at} was stopped by SIGKILL: fatal: not a git repository (or any of the parent directories): .git`,
      name: "a signal stopped git",
    },
    {
      change: { tail: [] },
      message: `pacca-cortex-api: \`git status --porcelain=v2 --branch -z\` ${at} exited with status 128`,
      name: "git printed nothing",
    },
    {
      change: { tail: ["error: first", "  fatal: last  ", "", "   "] },
      message: `pacca-cortex-api: \`git status --porcelain=v2 --branch -z\` ${at} exited with status 128: fatal: last`,
      name: "git's output ends in blank lines",
    },
    {
      change: { args: ["log", "--format=%h %s"] },
      message: `pacca-cortex-api: \`git log '--format=%h %s'\` ${at} exited with status 128: fatal: not a git repository (or any of the parent directories): .git`,
      name: "an argument needs quoting",
    },
  ])(
    "names the call, how it ended, and git's last words when $name",
    ({ change, message }) => {
      expect(toDiagnostic(catalog, { ...example, ...change }).message).toBe(
        message
      );
    }
  );
});
