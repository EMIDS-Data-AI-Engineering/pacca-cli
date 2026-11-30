import { describe, expect, it } from "vite-plus/test";

import { BranchSchema } from "./branch.ts";
import { renderLink } from "./link-view.ts";
import type { LinkResult } from "./results.ts";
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

const DEV = BranchSchema.parse("dev");

const LINKED: LinkResult = {
  branch: BranchSchema.parse("feature/x"),
  checkout: "/w/pacca-cortex-api/feature_x",
  link: "../../pacca-cortex-api/feature_x",
  previousLink: "../../pacca-cortex-api/dev",
  repo: "pacca-cortex-api",
};

const AT_HOME = { defaultBranch: DEV, pacca: ["pacca"] };

const text = (...paragraphs: readonly (readonly string[])[]) =>
  paragraphs
    .map((paragraph) => paragraph.map((line) => `${line}\n`).join(""))
    .join("\n");

describe(renderLink, () => {
  it("says what the link holds now and held before, how to start the stack on it, and that sync puts the repository back", () => {
    expect(renderLink(LINKED, AT_HOME, plainStyles)).toBe(
      text(
        [
          "pacca-cortex-api's link now holds ../../pacca-cortex-api/feature_x, the checkout of feature/x.",
          "It held ../../pacca-cortex-api/dev before.",
        ],
        [
          "To start the stack on it, run:",
          "  pacca up",
          "A running service keeps the old checkout until then.",
        ],
        [
          "A later sync that includes pacca-cortex-api puts it back on the default branch.",
          "To sync it and keep feature/x, run:",
          "  pacca sync pacca-cortex-api --use pacca-cortex-api=feature/x",
        ]
      )
    );
  });

  it("says when there was no link before", () => {
    expect(
      renderLink({ ...LINKED, previousLink: null }, AT_HOME, plainStyles)
    ).toContain(
      "the checkout of feature/x.\nThere was no link before.\n\nTo start"
    );
  });

  it("says the link already holds the checkout, and leaves out the old checkout", () => {
    expect(
      renderLink(
        { ...LINKED, previousLink: LINKED.link },
        AT_HOME,
        plainStyles
      ).split("\n\n", 2)
    ).toStrictEqual([
      "pacca-cortex-api's link already holds ../../pacca-cortex-api/feature_x, the checkout of feature/x.",
      "To start the stack on it, run:\n  pacca up",
    ]);
  });

  it("leaves out sync when the branch is the default branch", () => {
    expect(
      renderLink({ ...LINKED, branch: DEV }, AT_HOME, plainStyles)
    ).not.toContain("sync");
  });

  it("carries the workspace flag it is given in each command, quoted for sh", () => {
    expect(
      renderLink(
        LINKED,
        { defaultBranch: DEV, pacca: ["pacca", "-C", "/my work"] },
        plainStyles
      )
    ).toContain(
      "  pacca -C '/my work' up\n" +
        "A running service keeps the old checkout until then.\n\n" +
        "A later sync that includes pacca-cortex-api puts it back on the default branch.\n" +
        "To sync it and keep feature/x, run:\n" +
        "  pacca -C '/my work' sync pacca-cortex-api --use pacca-cortex-api=feature/x\n"
    );
  });

  it("shows the branch in magenta and the commands in bold, and nothing else in colour", () => {
    expect(renderLink(LINKED, AT_HOME, TAGGED)).toBe(
      text(
        [
          "pacca-cortex-api's link now holds ../../pacca-cortex-api/feature_x, the checkout of <magenta>feature/x</magenta>.",
          "It held ../../pacca-cortex-api/dev before.",
        ],
        [
          "To start the stack on it, run:",
          "  <bold>pacca up</bold>",
          "A running service keeps the old checkout until then.",
        ],
        [
          "A later sync that includes pacca-cortex-api puts it back on the default branch.",
          "To sync it and keep <magenta>feature/x</magenta>, run:",
          "  <bold>pacca sync pacca-cortex-api --use pacca-cortex-api=feature/x</bold>",
        ]
      )
    );
  });
});
