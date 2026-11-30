import { describe, expect, it } from "vite-plus/test";

import { parseCheckoutStatus, parseLeftRight } from "./checkout-status.ts";

const SHA = "0eb1928d3b52ea84ecdcafb3b0ec0b4b22822dd3";

const outputOf = (...fields: readonly string[]) =>
  fields.map((field) => `${field}\0`).join("");

const ON_DEV = [`# branch.oid ${SHA}`, "# branch.head dev"] as const;

const TRACKING = [...ON_DEV, "# branch.upstream origin/dev"] as const;

describe(parseCheckoutStatus, () => {
  it.each([
    {
      name: "a clean branch level with its upstream",
      fields: [...TRACKING, "# branch.ab +0 -0"],
      expected: { ahead: 0, behind: 0, branch: "dev", state: "clean" },
    },
    {
      name: "a branch ahead and behind",
      fields: [...TRACKING, "# branch.ab +10 -12"],
      expected: { ahead: 10, behind: 12, branch: "dev", state: "clean" },
    },
    {
      name: "a branch with no upstream",
      fields: ON_DEV,
      expected: { ahead: null, behind: null, branch: "dev", state: "clean" },
    },
    {
      name: "a branch whose upstream is gone",
      fields: TRACKING,
      expected: { ahead: null, behind: null, branch: "dev", state: "clean" },
    },
    {
      name: "a detached HEAD",
      fields: [`# branch.oid ${SHA}`, "# branch.head (detached)"],
      expected: { ahead: null, behind: null, branch: null, state: "clean" },
    },
    {
      name: "untracked files, one named with a newline",
      fields: [...TRACKING, "# branch.ab +1 -1", "? new\nline", "? untracked"],
      expected: { ahead: 1, behind: 1, branch: "dev", state: "dirty" },
    },
  ])("reads $name, as git 2.56.1 prints it", ({ expected, fields }) => {
    expect(parseCheckoutStatus(outputOf(...fields))).toStrictEqual({
      ...expected,
      commit: SHA,
    });
  });

  it("reads a branch with no commit yet", () => {
    expect(
      parseCheckoutStatus(
        outputOf("# branch.oid (initial)", "# branch.head fresh")
      )
    ).toStrictEqual({
      ahead: null,
      behind: null,
      branch: "fresh",
      commit: null,
      state: "clean",
    });
  });

  it("reads headers only before the first change, so a renamed file's old name cannot pose as one", () => {
    expect(
      parseCheckoutStatus(
        outputOf(
          ...ON_DEV,
          "2 R. N... 100644 100644 100644 a b R100 y",
          "# branch.head x"
        )
      )
    ).toMatchObject({ branch: "dev", state: "dirty" });
  });

  it("skips a header it does not know", () => {
    expect(parseCheckoutStatus(outputOf(...ON_DEV, "# stash 2")).state).toBe(
      "clean"
    );
  });

  it.each([
    { name: "branch.oid", fields: ["# branch.head dev"] },
    { name: "branch.head", fields: [`# branch.oid ${SHA}`] },
  ])("refuses output with no $name header", ({ fields, name }) => {
    expect(() => parseCheckoutStatus(outputOf(...fields))).toThrow(
      `git status gave no '${name}' header`
    );
  });

  it.each(["ahead", "+1 -2 extra", "x+1 -2"])(
    "refuses a branch.ab header of '%s'",
    (value) => {
      expect(() =>
        parseCheckoutStatus(outputOf(...TRACKING, `# branch.ab ${value}`))
      ).toThrow(`git status gave a 'branch.ab' header of '${value}'`);
    }
  );
});

describe(parseLeftRight, () => {
  it.each([
    { name: "level", output: "0\t0\n", expected: { ahead: 0, behind: 0 } },
    { name: "ahead", output: "3\t0\n", expected: { ahead: 3, behind: 0 } },
    {
      name: "both, with no newline",
      output: "1\t12",
      expected: { ahead: 1, behind: 12 },
    },
  ])("reads counts that are $name", ({ expected, output }) => {
    expect(parseLeftRight(output)).toStrictEqual(expected);
  });

  it.each(["", "1 2\n", "1\t\n", "1\t2\n\n", "-1\t2\n"])(
    "refuses counts of %j",
    (output) => {
      expect(() => parseLeftRight(output)).toThrow(
        `git rev-list gave counts of '${output}'`
      );
    }
  );
});
