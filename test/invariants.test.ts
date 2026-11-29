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
    "src/actions/nostics.ts:1:1: 'nostics' import is restricted",
    "src/adapters/process.ts:1:21: Unexpected use of 'process'",
    "src/domain/adapters.ts:1:1: '../adapters/run.ts' import is restricted",
    "src/domain/commander.ts:1:1: 'commander' import is restricted",
    "src/domain/fs.ts:1:1: 'node:fs' import is restricted",
    "src/utils/domain.ts:1:1: '../domain/stack.ts' import is restricted",
  ])("refuse %s", (expected) => {
    expect(lintPlanted()).toContain(expected);
  });
});
