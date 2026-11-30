import { readLinks } from "../adapters/links.ts";
import type { Variant } from "../domain/commands.ts";
import { PaccaError } from "../domain/problems.ts";

/**
 * Stops the run unless every repository's link leads to a checkout: a
 * workspace where none does was never synced, and one where some do not
 * names them.
 */
export const requireCheckouts = async (workspace: string, variant: Variant) => {
  const links = await readLinks(workspace);

  const [first, ...rest] = links.flatMap(({ checkout, repo }) =>
    checkout === null ? [repo] : []
  );

  if (first === undefined) {
    return;
  }

  throw new PaccaError([
    {
      variant,
      workspace,
      code: "PACCA_NOT_SYNCED",
      reason:
        rest.length + 1 === links.length
          ? { kind: "never" }
          : { kind: "some", repos: [first, ...rest] },
    },
  ]);
};
