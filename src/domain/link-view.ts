import type { Branch } from "./branch.ts";
import { lines, shellCommand } from "./format.ts";
import type { LinkResult } from "./results.ts";
import type { Styles } from "./styles.ts";

/**
 * What `link` did: what the link holds now and held before, how to start the
 * stack on it, and, for a branch other than the default, that a later sync
 * puts the repository back.
 */
export const renderLink = (
  { branch, link, previousLink, repo }: LinkResult,
  {
    defaultBranch,
    pacca,
  }: { readonly defaultBranch: Branch; readonly pacca: readonly string[] },
  styles: Styles
) => {
  const named = styles.magenta(branch);
  const changed = link !== previousLink;

  const command = (words: readonly string[]) =>
    `  ${styles.bold(shellCommand([...pacca, ...words]))}`;

  const before =
    previousLink === null
      ? "There was no link before."
      : `It held ${previousLink} before.`;

  return [
    lines([
      `${repo}'s link ${changed ? "now" : "already"} holds ${link}, the checkout of ${named}.`,
      ...(changed ? [before] : []),
    ]),
    lines([
      "To start the stack on it, run:",
      command(["up"]),
      ...(changed
        ? ["A running service keeps the old checkout until then."]
        : []),
    ]),
    ...(branch === defaultBranch
      ? []
      : [
          lines([
            `A later sync that includes ${repo} puts it back on the default branch.`,
            `To sync it and keep ${named}, run:`,
            command(["sync", repo, "--use", `${repo}=${branch}`]),
          ]),
        ]),
  ].join("\n");
};
