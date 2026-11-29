import { describe, expect, it } from "vite-plus/test";

import pkg from "../../package.json" with { type: "json" };
import { pacca } from "../support/helpers.ts";

describe("pacca --version", () => {
  it.each([{ args: ["--version"] }, { args: ["status", "--version"] }])(
    "pacca $args prints the version",
    ({ args }) => {
      expect(pacca(args)).toStrictEqual({
        status: 0,
        stderr: "",
        stdout: `${pkg.version}\n`,
      });
    }
  );
});
