import { describe, expect, it } from "vite-plus/test";

import { scanArgs } from "./scan.ts";

describe(scanArgs, () => {
  it.each([
    { args: [], command: null, json: false },
    { args: ["--json"], command: null, json: true },
    { args: ["--json", "--bogus"], command: null, json: true },
    { args: ["status"], command: "status", json: false },
    { args: ["status", "--json"], command: "status", json: true },
    { args: ["--json", "status"], command: "status", json: true },
    { args: ["-q", "bogus", "--json"], command: "bogus", json: true },
    { args: ["-C", "compose", "status"], command: "status", json: false },
    { args: ["--workspace", "compose", "ps"], command: "ps", json: false },
    { args: ["-qC", "compose", "ps"], command: "ps", json: false },
    { args: ["-Ccompose", "ps"], command: "ps", json: false },
    { args: ["--workspace=compose", "ps"], command: "ps", json: false },
    { args: ["--json", "compose", "ps"], command: "compose", json: true },
    { args: ["compose", "ps", "--json"], command: "compose", json: false },
    { args: ["-q", "compose", "--json"], command: "compose", json: false },
  ])("reads $args", ({ args, command, json }) => {
    expect(scanArgs(args)).toStrictEqual({ command, json });
  });
});
