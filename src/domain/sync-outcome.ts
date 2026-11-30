import type { Branch } from "./branch.ts";
import type { BranchMissingReason } from "./problems.ts";
import { REPOS } from "./repos.ts";
import type { LeftRepo, SyncHow } from "./results.ts";

export const RETRY_DELAYS_MS = [1000, 2000] as const;

export const IGNORE_FILE = ".ignore";

export const IGNORED = ".bare/\n.git\n";

export interface Target {
  readonly branch: Branch;
  readonly how: "fallback" | "pinned" | "planned";
  readonly onOrigin: boolean;
}

export type TargetDecision =
  | {
      readonly missing: {
        readonly branch: Branch;
        readonly reason: BranchMissingReason;
      };
    }
  | { readonly target: Target };

/**
 * The branch sync brings a repository to. A pin is the target, on origin or
 * only local, and a pin that is neither is missing. With no pin, the target is
 * the default branch where origin has it, else the fallback. A failure to ask
 * origin is thrown by `onOrigin`, and never leads to another branch.
 */
export const decideTarget = async (
  {
    branch,
    fallback,
    pin,
  }: {
    readonly branch: Branch;
    readonly fallback: Branch;
    readonly pin: Branch | null;
  },
  {
    hasLocal,
    onOrigin,
  }: {
    readonly hasLocal: (branch: Branch) => Promise<boolean>;
    readonly onOrigin: (branch: Branch) => Promise<boolean>;
  }
) => {
  const found = (target: Target) => ({ target }) satisfies TargetDecision;

  if (pin !== null) {
    if (await onOrigin(pin)) {
      return found({ branch: pin, how: "pinned", onOrigin: true });
    }

    return (await hasLocal(pin))
      ? found({ branch: pin, how: "pinned", onOrigin: false })
      : ({
          missing: { branch: pin, reason: { kind: "pinned" } },
        } satisfies TargetDecision);
  }

  if (await onOrigin(branch)) {
    return found({ branch, how: "planned", onOrigin: true });
  }

  return (await onOrigin(fallback))
    ? found({ branch: fallback, how: "fallback", onOrigin: true })
    : ({
        missing: { branch, reason: { fallback, kind: "neither" } },
      } satisfies TargetDecision);
};

/**
 * What sync does inside a checkout once the link holds it. A checkout with
 * uncommitted changes is left alone, unless it is already on a branch that
 * only exists locally, where sync would change nothing anyway.
 */
export const planUpdate = (
  { branch, onOrigin }: Target,
  {
    dirty,
    on,
    refs,
  }: {
    readonly dirty: boolean;
    readonly on: string | null;
    readonly refs: { readonly local: boolean; readonly origin: boolean };
  }
) => {
  if (dirty) {
    return on === branch && !onOrigin ? "keep" : "leave";
  }

  if (!onOrigin) {
    return "switch";
  }

  if (!refs.origin) {
    return "no-origin-ref";
  }

  return refs.local ? "fast-forward" : "track";
};

export const howOf = ({ how, onOrigin }: Target) =>
  (how === "pinned"
    ? { kind: how, onOrigin }
    : { kind: how }) satisfies SyncHow;

export const leftMessage = ({
  branch,
  cause,
  repo,
  target,
}: Omit<LeftRepo, "message">) => {
  if (cause === "diverged") {
    return `${repo}: local '${target}' has diverged from origin/${target}, left as is`;
  }

  if (branch === target) {
    return `${repo}: has uncommitted changes, on '${target}' but not fast-forwarded`;
  }

  const on = branch === null ? "with no branch checked out" : `on '${branch}'`;

  return `${repo}: has uncommitted changes, left ${on}, not '${target}'`;
};

const MAY_HOLD: ReadonlySet<string> = new Set([".pacca", IGNORE_FILE]);

/**
 * What stands in the way of making a workspace in a directory that is not one
 * yet: every entry but `.pacca`, `.ignore`, and a directory named after a
 * repository, which a first sync that failed leaves behind.
 */
export const inTheWay = (
  entries: readonly { readonly isDirectory: boolean; readonly name: string }[]
) =>
  entries
    .flatMap(({ isDirectory, name }) =>
      MAY_HOLD.has(name) || (isDirectory && REPOS.some((repo) => repo === name))
        ? []
        : [name]
    )
    .toSorted();
