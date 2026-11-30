import { describe, expect, it } from "vite-plus/test";

import { BranchSchema } from "./branch.ts";
import { planCheckout, worktreeName } from "./link.ts";
import type { Found } from "./link.ts";

const FEATURE = BranchSchema.parse("feature/x");

const NO_REFS = { local: false, origin: false };

const bare = (
  worktrees: Extract<Found, { layout: "bare" }>["worktrees"],
  refs = NO_REFS
) => ({ layout: "bare", refs, worktrees }) as const;

const worktree = (
  branch: string | null,
  path: string,
  { gone = false, locked = false } = {}
) => ({ branch, gone, locked, path });

describe(worktreeName, () => {
  it("replaces each slash in the branch with an underscore", () => {
    expect(worktreeName(BranchSchema.parse("feature/a/b"))).toBe("feature_a_b");
  });
});

describe(planCheckout, () => {
  it("finds no checkout without a clone", () => {
    expect(planCheckout(FEATURE, { layout: null })).toStrictEqual({
      kind: "none",
      reason: { kind: "no-clone" },
    });
  });

  it("uses a plain clone on the branch itself", () => {
    expect(
      planCheckout(FEATURE, { dir: "/w/r", layout: "clone", on: "feature/x" })
    ).toStrictEqual({ dir: "/w/r", kind: "use" });
  });

  it.each([{ on: "dev" }, { on: null }])(
    "refuses a plain clone on $on, saying where it is",
    ({ on }) => {
      expect(
        planCheckout(FEATURE, { on, dir: "/w/r", layout: "clone" })
      ).toStrictEqual({ kind: "none", reason: { on, kind: "clone-on" } });
    }
  );

  it("uses the worktree on the branch, and passes over the others", () => {
    expect(
      planCheckout(
        FEATURE,
        bare(
          [
            worktree("dev", "/w/r/dev"),
            worktree(null, "/w/r/detached"),
            worktree("feature/x", "/w/r/feature_x"),
          ],
          { local: true, origin: true }
        )
      )
    ).toStrictEqual({ dir: "/w/r/feature_x", kind: "use" });
  });

  it.each([{ locked: false }, { locked: true }])(
    "names the worktree on the branch when its directory is gone, even when the branch could be added again, and says whether git holds it locked: $locked",
    ({ locked }) => {
      expect(
        planCheckout(
          FEATURE,
          bare(
            [worktree("feature/x", "/w/r/feature_x", { locked, gone: true })],
            {
              local: true,
              origin: true,
            }
          )
        )
      ).toStrictEqual({
        kind: "none",
        reason: { locked, kind: "worktree-gone", worktree: "/w/r/feature_x" },
      });
    }
  );

  it.each([
    { from: "local", refs: { local: true, origin: true } },
    { from: "local", refs: { local: true, origin: false } },
    { from: "origin", refs: { local: false, origin: true } },
  ] as const)(
    "adds a worktree from $from when no worktree is on the branch: $refs",
    ({ from, refs }) => {
      expect(
        planCheckout(FEATURE, bare([worktree("dev", "/w/r/dev")], refs))
      ).toStrictEqual({ from, kind: "add" });
    }
  );

  it("finds no checkout when the branch is neither local nor on origin", () => {
    expect(
      planCheckout(FEATURE, bare([worktree("dev", "/w/r/dev")]))
    ).toStrictEqual({ kind: "none", reason: { kind: "no-branch" } });
  });
});
