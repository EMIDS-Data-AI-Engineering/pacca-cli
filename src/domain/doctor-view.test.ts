import { describe, expect, it } from "vite-plus/test";

import { renderDoctor } from "./doctor-view.ts";
import type { Check } from "./results.ts";
import { plainStyles } from "./styles.ts";
import type { Styles } from "./styles.ts";

const CHECKS: readonly Check[] = [
  {
    id: "settings",
    status: "fail",
    summary: "variable PACCA_JOBS '0' is not a whole number from 1 to 32",
    fix: "set PACCA_JOBS to a whole number from 1 to 32, or unset it",
  },
  {
    id: "config",
    status: "ok",
    summary: "the config file is '/home/you/.config/pacca/config.json'",
    fix: null,
  },
  {
    id: "workspace",
    status: "warn",
    summary:
      "'/work', from -C, is a workspace, but pacca-cortex-ui has no checkout",
    fix: "run `pacca sync pacca-cortex-ui`",
  },
];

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

describe(renderDoctor, () => {
  it("writes one line per check in its order, with the fix under each check that has one", () => {
    expect(renderDoctor({ checks: CHECKS }, plainStyles)).toBe(
      [
        "✗ settings   variable PACCA_JOBS '0' is not a whole number from 1 to 32",
        "             fix: set PACCA_JOBS to a whole number from 1 to 32, or unset it",
        "✓ config     the config file is '/home/you/.config/pacca/config.json'",
        "! workspace  '/work', from -C, is a workspace, but pacca-cortex-ui has no checkout",
        "             fix: run `pacca sync pacca-cortex-ui`",
        "",
      ].join("\n")
    );
  });

  it.each([
    { mark: "<green>✓</green>", status: "ok" },
    { mark: "<yellow>!</yellow>", status: "warn" },
    { mark: "<red>✗</red>", status: "fail" },
    { mark: "<dim>-</dim>", status: "skip" },
  ] as const)("colours only the $status mark", ({ mark, status }) => {
    const check: Check =
      status === "ok"
        ? { status, id: "config", summary: "fine", fix: null }
        : { status, id: "config", summary: "not fine", fix: "mend it" };

    expect(renderDoctor({ checks: [check] }, TAGGED).split("\n")[0]).toBe(
      `${mark} config  ${check.summary}`
    );
  });
});
