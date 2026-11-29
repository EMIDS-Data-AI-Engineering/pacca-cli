import { spawnSync } from "node:child_process";
import { cpSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import { describe, expect, it } from "vite-plus/test";

import { layerOverrides } from "../tools/layers.ts";

const VP = path.join(import.meta.dirname, "../node_modules/.bin/vp");

const lintPlanted = () => {
  const dir = mkdtempSync(path.join(tmpdir(), "planted-"));
  cpSync(path.join(import.meta.dirname, "fixture/planted"), dir, {
    recursive: true,
  });
  const config = path.join(dir, ".oxlintrc.json");
  writeFileSync(config, JSON.stringify({ overrides: layerOverrides }));

  return spawnSync(VP, ["lint", "-c", config, "--format", "unix", dir], {
    encoding: "utf-8",
  }).stdout;
};

describe("import rules", () => {
  it.each([
    "src/actions/cli.ts:1:1: '../cli/program.ts' import is restricted",
    "src/actions/nostics.ts:1:1: 'nostics' import is restricted",
    "src/actions/style.ts:1:10: 'styleText' import from 'node:util' is restricted",
    "src/actions/util-default.ts:1:8: 'default' import from 'node:util' is restricted",
    "src/adapters/actions.ts:1:1: '../actions/up.ts' import is restricted",
    "src/adapters/cli.ts:1:1: '../cli/program.ts' import is restricted",
    "src/adapters/git.ts:1:1: 'node:child_process' import is restricted",
    "src/adapters/process.ts:1:21: Unexpected use of 'process'",
    "src/adapters/run.ts:3:1: '../actions/up.ts' import is restricted",
    "src/domain/actions.ts:1:1: '../actions/up.ts' import is restricted",
    "src/domain/adapters.ts:1:1: '../adapters/run.ts' import is restricted",
    "src/domain/cli.ts:1:1: '../cli/program.ts' import is restricted",
    "src/domain/commander.ts:1:1: 'commander' import is restricted",
    "src/domain/fs.ts:1:1: 'node:fs' import is restricted",
    "src/utils/domain.ts:1:1: '../domain/stack.ts' import is restricted",
  ])("refuse %s", (expected) => {
    expect(lintPlanted()).toContain(expected);
  });

  it.each([
    ["src/adapters/run.ts", "node:child_process"],
    ["src/adapters/terminal.ts", "styleText"],
  ])("let %s import %s", (file, name) => {
    const refused = lintPlanted()
      .split("\n")
      .filter(
        (line) => line.includes(`/${file}:`) && line.includes(`'${name}'`)
      );

    expect(refused).toStrictEqual([]);
  });
});
