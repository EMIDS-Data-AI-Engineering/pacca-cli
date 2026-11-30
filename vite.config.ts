import ultraciteFmt from "ultracite/oxfmt";
import antiSlop from "ultracite/oxlint/anti-slop";
import core from "ultracite/oxlint/core";
import { selectJsPlugins } from "ultracite/oxlint/js-plugins";
import landmines from "ultracite/oxlint/landmines";
import vitest from "ultracite/oxlint/vitest";
import { defineConfig } from "vite-plus";

import { layerOverrides } from "./tools/layers.ts";

const jsPlugins = selectJsPlugins(["github", "sonarjs"]);

export default defineConfig({
  staged: {
    "*": "vp check --fix",
  },
  pack: {
    entry: ["src/main.ts"],
    platform: "node",
    dts: false,
    exports: { exclude: ["main"] },
  },
  lint: {
    extends: [core, vitest, antiSlop, landmines, jsPlugins],
    env: { browser: false, node: true },
    ignorePatterns: [...core.ignorePatterns, "test/fixture/planted/**"],
    options: { typeAware: true, typeCheck: true },
    rules: { "sonarjs/no-empty-test-file": "off" },
    overrides: [
      ...layerOverrides,
      {
        files: ["**/*.test.ts"],
        rules: { "sonarjs/no-empty-test-file": "error" },
      },
    ],
  },
  fmt: {
    ...ultraciteFmt,
    ignorePatterns: [...ultraciteFmt.ignorePatterns, "CLAUDE.md"],
  },
  test: {
    coverage: {
      provider: "v8",
      autoAttachSubprocess: true,
      include: ["src/**/*.ts"],
      exclude: ["src/**/*.test.ts"],
    },
    projects: [
      { test: { name: "unit", include: ["src/**/*.test.ts"] } },
      {
        test: {
          name: "e2e",
          include: ["test/e2e/**/*.test.ts"],
          globalSetup: ["test/fixture/setup.ts"],
          // oxlint-disable-next-line landmines-testing/no-flake-masking -- cli-rebuild-prompt.md:754 asks for it: each e2e test starts node and git as processes
          testTimeout: 30_000,
        },
      },
      { test: { name: "invariants", include: ["test/invariants.test.ts"] } },
    ],
  },
});
