import { describe, expect, it } from "vite-plus/test";

import { doneLine, noteLine, stepHeader } from "./lines.ts";
import { plainStyles } from "./styles.ts";
import type { Styles } from "./styles.ts";

const TAGGED: Styles = {
  ...plainStyles,
  green: (text) => `<green>${text}</green>`,
  teal: (text) => `<teal>${text}</teal>`,
  yellow: (text) => `<yellow>${text}</yellow>`,
};

describe(stepHeader, () => {
  it("numbers a step of a command that has more than one, with the arrow in teal", () => {
    expect(
      stepHeader({ count: 8, index: 2, title: "Building the images" }, TAGGED)
    ).toBe("<teal>==></teal> [2/8] Building the images\n");
  });

  it("shows no number for a command with one step", () => {
    expect(
      stepHeader({ count: 1, index: 1, title: "Pointing the link" }, TAGGED)
    ).toBe("<teal>==></teal> Pointing the link\n");
  });
});

describe(doneLine, () => {
  it("starts with a green tick", () => {
    expect(doneLine("added", TAGGED)).toBe("<green>✓</green> added\n");
  });
});

describe(noteLine, () => {
  it("starts with a yellow mark", () => {
    expect(noteLine("cleared", TAGGED)).toBe("<yellow>!</yellow> cleared\n");
  });
});
