import { describe, expect, it } from "vite-plus/test";

import pkg from "../../package.json" with { type: "json" };
import { program } from "./program.ts";

describe("pacca --version", () => {
  it("reports the package version", () => {
    expect(program.version()).toBe(pkg.version);
  });
});
