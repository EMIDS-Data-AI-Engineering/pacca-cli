import { describe, expect, it } from "vite-plus/test";

import { BranchSchema } from "./branch.ts";
import type { SyncHow, SyncRow } from "./results.ts";
import { plainStyles } from "./styles.ts";
import type { Styles } from "./styles.ts";
import { renderLeft, rowWidths, syncRowLine } from "./sync-view.ts";

const DEV = BranchSchema.parse("dev");

const tagged: Styles = {
  bold: (text) => `<b>${text}</b>`,
  dim: (text) => `<dim>${text}</dim>`,
  green: (text) => `<green>${text}</green>`,
  magenta: (text) => `<magenta>${text}</magenta>`,
  red: (text) => `<red>${text}</red>`,
  teal: (text) => `<teal>${text}</teal>`,
  yellow: (text) => `<yellow>${text}</yellow>`,
};

const row = (how: SyncHow, branch: string | null = "dev") =>
  ({ branch, how, repo: "pacca-cortex-api", sha: "1a2b3c4" }) satisfies SyncRow;

const widths = rowWidths(
  ["pacca-cortex-api", "pacca-connector-inference"],
  ["dev", "feature/x"]
);

const line = (how: SyncHow, branch?: string | null, styles = plainStyles) =>
  syncRowLine(row(how, branch), { widths, defaultBranch: DEV }, styles);

describe(syncRowLine, () => {
  it("pads the repository and branch columns to the widest of each", () => {
    expect([
      line({ kind: "planned" }),
      syncRowLine(
        {
          branch: "feature/x",
          how: { kind: "pinned", onOrigin: true },
          repo: "pacca-connector-inference",
          sha: "9f8e7d6",
        },
        { widths, defaultBranch: DEV },
        plainStyles
      ),
    ]).toStrictEqual([
      "✓ pacca-cortex-api           dev        1a2b3c4\n",
      "✓ pacca-connector-inference  feature/x  9f8e7d6  --use\n",
    ]);
  });

  it.each([
    {
      expected:
        "✓ pacca-cortex-api           main       1a2b3c4  no 'dev' branch\n",
      how: { kind: "fallback" },
      on: "main",
    },
    {
      expected:
        "✓ pacca-cortex-api           feature/x  1a2b3c4  --use, not on origin\n",
      how: { kind: "pinned", onOrigin: false },
      on: "feature/x",
    },
    {
      expected:
        "! pacca-cortex-api           dev        1a2b3c4  uncommitted changes\n",
      how: { cause: "uncommitted", kind: "left" },
      on: "dev",
    },
    {
      expected:
        "! pacca-cortex-api           dev        1a2b3c4  diverged from origin\n",
      how: { cause: "diverged", kind: "left" },
      on: "dev",
    },
    {
      expected:
        "! pacca-cortex-api           (detached)  1a2b3c4  uncommitted changes\n",
      how: { cause: "uncommitted", kind: "left" },
      on: null,
    },
  ] as const)("notes $how.kind as it came out", ({ expected, how, on }) => {
    expect(line(how, on)).toBe(expected);
  });

  it.each([
    {
      expected:
        "<green>✓</green> pacca-cortex-api           dev        1a2b3c4\n",
      how: { kind: "planned" },
    },
    {
      expected:
        "<green>✓</green> pacca-cortex-api           <yellow>dev</yellow>        1a2b3c4  no 'dev' branch\n",
      how: { kind: "fallback" },
    },
    {
      expected:
        "<green>✓</green> pacca-cortex-api           <magenta>dev</magenta>        1a2b3c4  --use\n",
      how: { kind: "pinned", onOrigin: true },
    },
    {
      expected:
        "<yellow>!</yellow> pacca-cortex-api           dev        1a2b3c4  <yellow>diverged from origin</yellow>\n",
      how: { cause: "diverged", kind: "left" },
    },
  ] as const)(
    "colours a $how.kind row's branch and note",
    ({ expected, how }) => {
      expect(line(how, "dev", tagged)).toBe(expected);
    }
  );
});

describe(renderLeft, () => {
  it("lists each repository left alone after a blank line, and nothing when none was", () => {
    expect({
      none: renderLeft([]),
      some: renderLeft([
        {
          branch: "dev",
          cause: "diverged",
          message: "pacca-cortex-api: local 'dev' has diverged",
          repo: "pacca-cortex-api",
          target: DEV,
        },
        {
          branch: "feature/y",
          cause: "uncommitted",
          message: "pacca-cortex-ui: has uncommitted changes",
          repo: "pacca-cortex-ui",
          target: DEV,
        },
      ]),
    }).toStrictEqual({
      none: "",
      some: "\npacca-cortex-api: local 'dev' has diverged\npacca-cortex-ui: has uncommitted changes\n",
    });
  });
});
