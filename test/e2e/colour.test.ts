import { describe, expect, it } from "vite-plus/test";

import { pacca } from "../support/helpers.ts";

const usageError = (env: Readonly<Record<string, string>>) =>
  pacca(["--bogus"], { env }).stderr.split("\n", 1)[0];

describe("colour", () => {
  it("prints an error's code in red where stderr has colour, and plain where it has none", () => {
    expect({
      forced: usageError({ FORCE_COLOR: "1", TERM: "xterm" }),
      pipe: usageError({}),
    }).toStrictEqual({
      forced:
        "\u001B[1m\u001B[31m[PACCA_USAGE]\u001B[39m\u001B[22m unknown option '--bogus'",
      pipe: "[PACCA_USAGE] unknown option '--bogus'",
    });
  });
});
