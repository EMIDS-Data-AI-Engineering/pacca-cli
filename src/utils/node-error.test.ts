import { readFile } from "node:fs/promises";
import path from "node:path";

import { describe, expect, it } from "vite-plus/test";

import { hasErrorCode } from "./node-error.ts";

const readMissingFile = async () => {
  try {
    return await readFile(path.join(import.meta.dirname, "no-such-file"));
  } catch (error) {
    return error;
  }
};

const missingFile = await readMissingFile();

describe(hasErrorCode, () => {
  it.each([
    {
      cause: missingFile,
      code: "ENOENT",
      expected: true,
      what: "a Node error with that code",
    },
    {
      cause: missingFile,
      code: "EPIPE",
      expected: false,
      what: "a Node error with another code",
    },
    {
      cause: new Error("no code"),
      code: "ENOENT",
      expected: false,
      what: "an Error with no code",
    },
    {
      cause: { code: "ENOENT" },
      code: "ENOENT",
      expected: false,
      what: "a value that is not an Error",
    },
  ])("$expected for $what", ({ cause, code, expected }) => {
    expect(hasErrorCode(cause, code)).toBe(expected);
  });
});
