import { describe, expect, it } from "vite-plus/test";

import { shownPath } from "./paths.ts";

describe(shownPath, () => {
  it.each([
    { cwd: "/home/you/work", file: "/home/you/work/a/b", shown: "a/b" },
    { cwd: "/home/you/work/a", file: "/home/you/work/b", shown: "../b" },
    { cwd: "/home/you/work/a/b/c/d", file: "/x", shown: "/x" },
    { cwd: "/home/you/work", file: "/home/you/work", shown: "." },
  ])("shows $file from $cwd as $shown", ({ cwd, file, shown }) => {
    expect(shownPath(file, cwd)).toBe(shown);
  });

  it("keeps the absolute path when the relative one is as long", () => {
    expect(shownPath("/a/c", "/a/d")).toBe("/a/c");
  });
});
