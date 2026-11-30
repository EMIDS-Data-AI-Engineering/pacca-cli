import { describe, expect, it } from "vite-plus/test";

import { BranchSchema } from "./branch.ts";
import type { SetupResult } from "./results.ts";
import { renderSetup, renderSetupRemove } from "./setup-view.ts";
import { plainStyles } from "./styles.ts";
import type { Styles } from "./styles.ts";

const tagged = (tag: string) => (text: string) => `<${tag}>${text}</${tag}>`;

const TAGGED: Styles = {
  bold: tagged("bold"),
  dim: tagged("dim"),
  green: tagged("green"),
  magenta: tagged("magenta"),
  red: tagged("red"),
  teal: tagged("teal"),
  yellow: tagged("yellow"),
};

const SAVED: SetupResult = {
  binOnPath: true,
  branch: null,
  configFile: "/c/pacca/config.json",
  fallback: null,
  launcher: "/h/.local/bin/pacca",
  workspace: "/w",
};

describe(renderSetup, () => {
  it("names the workspace alone when no branch is saved, and says pacca runs from any directory", () => {
    expect(renderSetup(SAVED, plainStyles)).toBe(
      "Saved the workspace /w.\nThe launcher /h/.local/bin/pacca runs pacca from any directory.\n"
    );
  });

  it("names each saved branch in magenta, and waits on PATH when the launcher's directory is not on it", () => {
    expect(
      renderSetup(
        {
          ...SAVED,
          binOnPath: false,
          branch: BranchSchema.parse("feat"),
          fallback: BranchSchema.parse("main"),
        },
        TAGGED
      )
    ).toBe(
      "Saved the workspace /w, the branch <magenta>feat</magenta>, and the fallback <magenta>main</magenta>.\nThe launcher /h/.local/bin/pacca runs pacca from any directory once its directory is on PATH.\n"
    );
  });

  it("names the fallback without a branch", () => {
    expect(
      renderSetup({ ...SAVED, fallback: BranchSchema.parse("main") }, TAGGED)
    ).toBe(
      "Saved the workspace /w and the fallback <magenta>main</magenta>.\nThe launcher /h/.local/bin/pacca runs pacca from any directory.\n"
    );
  });
});

describe(renderSetupRemove, () => {
  it.each([
    {
      expected: "There was nothing to remove.\n",
      kept: [],
      removed: [],
    },
    {
      expected: "Removed /a, /b, and /c.\n",
      kept: [],
      removed: ["/a", "/b", "/c"],
    },
    {
      expected:
        "There was nothing to remove.\nKept /l, which pacca did not make.\n",
      kept: ["/l"],
      removed: [],
    },
  ])("says $expected", ({ expected, kept, removed }) => {
    expect(renderSetupRemove({ kept, removed })).toBe(expected);
  });
});
