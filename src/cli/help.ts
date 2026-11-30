import { Help } from "@commander-js/extra-typings";

import { boldWhereColoured } from "../adapters/terminal.ts";
import { EXIT_STATUSES } from "../domain/exit.ts";
import { REPOS, shortName } from "../domain/repos.ts";
import { VARIABLES } from "../domain/settings.ts";

export const HELP_WIDTH = 80;

export const styleTitle = boldWhereColoured;

const helper = new Help();

helper.helpWidth = HELP_WIDTH;

const itemList = (
  heading: string,
  items: readonly (readonly [term: string, description: string])[]
) => {
  const termWidth = Math.max(...items.map(([term]) => term.length));

  return [
    styleTitle(heading),
    ...items.map(([term, description]) =>
      helper.formatItem(term, termWidth, description, helper)
    ),
    "",
  ];
};

export const TOP_LEVEL_EPILOGUE = [
  "",
  ...itemList(
    "Repositories, each by its full or short name:",
    REPOS.map((name) => [name, shortName(name)] as const)
  ),
  ...itemList(
    "Variables:",
    Object.entries(VARIABLES).map(
      ([name, { default: value, meaning }]) =>
        [name, `${meaning}\ndefault: ${value}`] as const
    )
  ),
  ...itemList(
    "Exit statuses:",
    EXIT_STATUSES.map(
      ({ meaning, status }) => [String(status), meaning] as const
    )
  ),
  styleTitle("JSON:"),
  "  With --json, pacca prints one JSON document on stdout. README.md shows",
  "  the result of each command.",
  "",
  "Run `pacca help <command>` or `pacca <command> --help` for one command.",
].join("\n");

export interface HelpSection {
  readonly heading: string;
  readonly lines: readonly string[];
}

export const commandEpilogue = (
  changes: readonly string[],
  example: string,
  sections: readonly HelpSection[] = []
) =>
  [
    ...sections,
    { heading: "What it changes:", lines: changes },
    { heading: "Example:", lines: [example] },
  ]
    .flatMap(({ heading, lines }) => [
      "",
      styleTitle(heading),
      ...lines.map((line) => `  ${line}`),
    ])
    .join("\n");
