import type { Branch } from "./branch.ts";
import type { CheckoutReason } from "./problems.ts";

export interface LinkRequest {
  readonly branch: Branch;
}

/** The directory name of a new worktree: the branch with each `/` as `_`. */
export const worktreeName = (branch: Branch) => branch.replaceAll("/", "_");

interface ListedCheckout {
  readonly branch: string | null;
  readonly gone: boolean;
  readonly locked: boolean;
  readonly path: string;
}

export type Found =
  | { readonly layout: null }
  | {
      readonly dir: string;
      readonly layout: "clone";
      readonly on: string | null;
    }
  | {
      readonly layout: "bare";
      readonly refs: { readonly local: boolean; readonly origin: boolean };
      readonly worktrees: readonly ListedCheckout[];
    };

export type CheckoutPlan =
  | { readonly kind: "add"; readonly from: "local" | "origin" }
  | { readonly kind: "none"; readonly reason: CheckoutReason }
  | { readonly kind: "use"; readonly dir: string };

const none = (reason: CheckoutReason) =>
  ({ reason, kind: "none" }) satisfies CheckoutPlan;

/**
 * Where the checkout of `branch` comes from, given what the repository holds.
 * A plain clone has one checkout, on the branch it is on. A bare layout uses
 * the worktree on the branch, or adds one from the local branch, or else from
 * `origin/<branch>` as of the last fetch.
 */
export const planCheckout = (branch: Branch, found: Found) => {
  if (found.layout === null) {
    return none({ kind: "no-clone" });
  }

  if (found.layout === "clone") {
    return found.on === branch
      ? ({ dir: found.dir, kind: "use" } satisfies CheckoutPlan)
      : none({ kind: "clone-on", on: found.on });
  }

  const worktree = found.worktrees.find((each) => each.branch === branch);

  if (worktree !== undefined) {
    return worktree.gone
      ? none({
          kind: "worktree-gone",
          locked: worktree.locked,
          worktree: worktree.path,
        })
      : ({ dir: worktree.path, kind: "use" } satisfies CheckoutPlan);
  }

  if (found.refs.local) {
    return { from: "local", kind: "add" } satisfies CheckoutPlan;
  }

  return found.refs.origin
    ? ({ from: "origin", kind: "add" } satisfies CheckoutPlan)
    : none({ kind: "no-branch" });
};
