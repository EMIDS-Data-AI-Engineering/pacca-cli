import * as z from "zod";

import { parseJson } from "../utils/json.ts";
import type { Recipe } from "./recipes.ts";
import type { RepoName } from "./repos.ts";

/** The file pacca writes inside each directory it installs. */
export const STAMP = ".pacca-install";

const StampSchema = z.strictObject({
  complete: z.boolean(),
  fingerprint: z.string(),
});

export const stampText = (fingerprint: string, complete: boolean) =>
  `${JSON.stringify({ complete, fingerprint })}\n`;

/**
 * What stands where a recipe's output directory goes. `empty` is a directory
 * with no entries, which holds nothing anyone put there.
 */
export type OutputSight =
  | { readonly kind: "absent" }
  | { readonly kind: "empty" }
  | { readonly kind: "present"; readonly stamp: string | null };

export type OutputState = "absent" | "current" | "foreign" | "stale";

/**
 * `current` when the stamp is complete and holds the fingerprint, `stale`
 * when it is pacca's stamp but from other inputs, never completed, or no
 * longer readable, and `foreign` when the directory has no stamp. An empty
 * directory counts as absent: an install stopped before its stamp went in
 * leaves one, and there is nothing in it to keep.
 */
export const outputStateOf = (sight: OutputSight, fingerprint: string) => {
  if (sight.kind === "absent" || sight.kind === "empty") {
    return "absent" satisfies OutputState;
  }

  if (sight.stamp === null) {
    return "foreign" satisfies OutputState;
  }

  const read = parseJson(sight.stamp);
  const stamp = read.ok ? StampSchema.safeParse(read.value) : null;

  return stamp?.success === true &&
    stamp.data.complete &&
    stamp.data.fingerprint === fingerprint
    ? ("current" satisfies OutputState)
    : ("stale" satisfies OutputState);
};

export type Planned = "current" | "due" | "kept";

/**
 * What install does with a recipe's output: nothing when it is current,
 * nothing to a `.venv` someone else made, and otherwise installs. A
 * `node_modules` someone else made is replaced, because it holds only what
 * the lockfile names.
 */
export const plannedFor = (recipe: Recipe, state: OutputState) => {
  if (state === "current") {
    return "current" satisfies Planned;
  }

  return state === "foreign" && recipe.kind === "python"
    ? ("kept" satisfies Planned)
    : ("due" satisfies Planned);
};

export const KEPT_REASON = ".venv was not made by pacca, so it is left alone";

/** The repositories whose due installs need each tool that is missing. */
export const missingTools = <Tool extends string>(
  due: readonly { readonly repo: RepoName; readonly tool: Tool }[],
  isMissing: (tool: Tool) => boolean
) => {
  const byTool = new Map<Tool, RepoName[]>();

  for (const { repo, tool } of due) {
    if (isMissing(tool)) {
      const repos = byTool.get(tool) ?? [];

      if (!repos.includes(repo)) {
        byTool.set(tool, [...repos, repo]);
      }
    }
  }

  return byTool;
};
