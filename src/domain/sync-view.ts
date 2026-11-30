import type { Branch } from "./branch.ts";
import { lines } from "./format.ts";
import type { LeftRepo, SyncHow, SyncRow } from "./results.ts";
import { unstyled } from "./styles.ts";
import type { Styles } from "./styles.ts";

export interface RowWidths {
  readonly branch: number;
  readonly repo: number;
}

export const DETACHED = "(detached)";

const widest = (texts: readonly string[]) =>
  Math.max(0, ...texts.map((text) => text.length));

/**
 * The widths of the repository and branch columns, from the repositories and
 * target branches known before the first row goes out. A branch a checkout
 * was left on can be wider, and then pushes the rest of its row along.
 */
export const rowWidths = (
  repos: readonly string[],
  branches: readonly string[]
) => ({ branch: widest(branches), repo: widest(repos) }) satisfies RowWidths;

const padded = (shown: string, plain: string, width: number) =>
  `${shown}${" ".repeat(Math.max(0, width - plain.length))}`;

const noteOf = (how: SyncHow, defaultBranch: Branch, { yellow }: Styles) => {
  switch (how.kind) {
    case "fallback": {
      return `no '${defaultBranch}' branch`;
    }

    case "left": {
      return yellow(
        how.cause === "uncommitted"
          ? "uncommitted changes"
          : "diverged from origin"
      );
    }

    case "pinned": {
      return how.onOrigin ? "--use" : "--use, not on origin";
    }

    case "planned": {
      return "";
    }

    default: {
      return how satisfies never;
    }
  }
};

const BRANCH_STYLE = {
  fallback: "yellow",
  left: null,
  pinned: "magenta",
  planned: null,
} as const satisfies Record<SyncHow["kind"], keyof Styles | null>;

/**
 * One repository's row: a mark, the repository, the branch, the short sha,
 * and a note on how the repository came out.
 */
export const syncRowLine = (
  { branch, how, repo, sha }: SyncRow,
  { defaultBranch, widths }: { defaultBranch: Branch; widths: RowWidths },
  styles: Styles
) => {
  const shownBranch = branch ?? DETACHED;
  const style = BRANCH_STYLE[how.kind];
  const colour = style === null ? unstyled : styles[style];
  const note = noteOf(how, defaultBranch, styles);

  const mark = how.kind === "left" ? styles.yellow("!") : styles.green("✓");

  const cells = [
    padded(repo, repo, widths.repo),
    padded(colour(shownBranch), shownBranch, widths.branch),
    sha ?? "",
    ...(note === "" ? [] : [note]),
  ];

  return `${mark} ${cells.join("  ")}\n`;
};

/** Each repository left alone, with its full reason, after the rows. */
export const renderLeft = (left: readonly LeftRepo[]) =>
  left.length === 0 ? "" : `\n${lines(left.map(({ message }) => message))}`;
