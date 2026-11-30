import { describe, expect, it } from "vite-plus/test";

import { parseWorktreeList } from "./worktree-list.ts";

const SHA = "ea0ddf758d5f8d96f0c2d4a3b92a1a1b84aadf0c";

const listOf = (...records: readonly (readonly string[])[]) =>
  records.map((fields) => `${fields.join("\0")}\0\0`).join("");

describe(parseWorktreeList, () => {
  it("reads each worktree that git 2.56.1 lists for a bare repository", () => {
    const output = listOf(
      ["worktree /w/repo/.bare", "bare"],
      ["worktree /w/repo/detached", `HEAD ${SHA}`, "detached"],
      ["worktree /w/repo/dev", `HEAD ${SHA}`, "branch refs/heads/dev"],
      [
        "worktree /w/repo/feature_x",
        `HEAD ${SHA}`,
        "branch refs/heads/feature/x",
      ],
      [
        "worktree /w/repo/fresh",
        `HEAD ${"0".repeat(40)}`,
        "branch refs/heads/fresh",
      ],
      [
        "worktree /w/repo/gone",
        `HEAD ${SHA}`,
        "branch refs/heads/gone",
        "prunable gitdir file points to non-existent location",
      ],
      [
        "worktree /w/repo/locked",
        `HEAD ${SHA}`,
        "branch refs/heads/locked",
        "locked line one\nline two",
      ]
    );

    const checkout = {
      head: SHA,
      kind: "checkout",
      locked: false,
      prunable: false,
    } as const;

    expect(parseWorktreeList(output)).toStrictEqual([
      { kind: "bare", path: "/w/repo/.bare" },
      { ...checkout, branch: null, path: "/w/repo/detached" },
      { ...checkout, branch: "dev", path: "/w/repo/dev" },
      { ...checkout, branch: "feature/x", path: "/w/repo/feature_x" },
      { ...checkout, branch: "fresh", head: null, path: "/w/repo/fresh" },
      { ...checkout, branch: "gone", path: "/w/repo/gone", prunable: true },
      { ...checkout, branch: "locked", locked: true, path: "/w/repo/locked" },
    ]);
  });

  it.each([`00${SHA.slice(2)}`, `${SHA.slice(0, -2)}00`])(
    "keeps a commit that starts or ends with zeros: %s",
    (head) => {
      const [worktree] = parseWorktreeList(
        listOf(["worktree /w/clone", `HEAD ${head}`, "branch refs/heads/dev"])
      );

      expect(worktree).toHaveProperty("head", head);
    }
  );

  it("reads a clone's own worktree", () => {
    expect(
      parseWorktreeList(
        listOf(["worktree /w/clone", `HEAD ${SHA}`, "branch refs/heads/dev"])
      )
    ).toStrictEqual([
      {
        branch: "dev",
        head: SHA,
        kind: "checkout",
        locked: false,
        path: "/w/clone",
        prunable: false,
      },
    ]);
  });

  it("keeps a path that holds a space and a newline whole", () => {
    const [worktree] = parseWorktreeList(
      listOf([
        "worktree /w/with space\nand newline",
        `HEAD ${SHA}`,
        "branch refs/heads/spaced",
      ])
    );

    expect(worktree?.path).toBe("/w/with space\nand newline");
  });

  it("reads the last record when git leaves off its closing empty line", () => {
    expect(
      parseWorktreeList(
        ["worktree /w/clone", `HEAD ${SHA}`, "detached"].join("\0")
      )
    ).toHaveLength(1);
  });

  it("refuses a record that does not start with its path", () => {
    expect(() =>
      parseWorktreeList(listOf([`HEAD ${SHA}`, "detached"]))
    ).toThrow(
      `git worktree list gave a record that does not start with its path: 'HEAD ${SHA}'`
    );
  });

  it("refuses a branch outside refs/heads/", () => {
    expect(() =>
      parseWorktreeList(
        listOf(["worktree /w/clone", `HEAD ${SHA}`, "branch refs/tags/v1"])
      )
    ).toThrow(
      "git worktree list gave a branch outside refs/heads/: 'refs/tags/v1'"
    );
  });
});
