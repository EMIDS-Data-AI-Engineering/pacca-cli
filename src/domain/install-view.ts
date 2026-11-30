import { durationOf, listOf } from "./format.ts";
import type { InstallEntry, InstallRow, RemoveRow } from "./results.ts";
import type { Styles } from "./styles.ts";

const KIND = { node: "Node", python: "Python" } as const;

const entryText = (entry: InstallEntry, { red, yellow }: Styles) => {
  const packages = `${KIND[entry.kind]} packages`;

  switch (entry.outcome) {
    case "current": {
      return `${packages} up to date`;
    }

    case "failed": {
      return red(`${packages} failed: ${entry.reason}`);
    }

    case "installed": {
      return `${packages} installed  ${durationOf(entry.ms)}`;
    }

    case "kept": {
      return yellow(`${packages} kept: ${entry.reason}`);
    }

    case "toolMissing": {
      return yellow(`${packages} not installed: ${entry.reason}`);
    }

    default: {
      return entry satisfies never;
    }
  }
};

/** One repository's row: what each of its installs came to. */
export const installRowLine = (
  { installs, repo }: InstallRow,
  width: number,
  styles: Styles
) => {
  const texts =
    installs.length === 0
      ? ["nothing to install"]
      : installs.map((entry) => entryText(entry, styles));

  return `${repo.padEnd(width)}  ${texts.join("; ")}\n`;
};

/** One repository's row of `install --remove`. */
export const removeRowLine = (
  { kept, removed, repo }: RemoveRow,
  width: number,
  { yellow }: Styles
) => {
  const texts = [
    ...(removed.length === 0 ? [] : [`removed ${listOf(removed)}`]),
    ...kept.map((dir) => yellow(`${dir}: not made by pacca, left alone`)),
  ];

  return `${repo.padEnd(width)}  ${texts.length === 0 ? "nothing pacca installed is here" : texts.join("; ")}\n`;
};

/** The note after a new worktree whose files declare packages. */
export const packagesNote = (repo: string) =>
  `${repo}  \`pacca install ${repo}\` installs the packages the new worktree declares`;

/** The note for a UI whose image runs another Node major than the host. */
export const nodeNote = ({
  host,
  image,
  repo,
}: {
  readonly host: number;
  readonly image: number;
  readonly repo: string;
}) =>
  `${repo}'s image runs Node ${image}, but the node on PATH is Node ${host}, so packages built here may not match the image`;
