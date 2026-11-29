import { boldWhereColoured } from "../adapters/terminal.ts";
import { EXIT_STATUSES } from "../domain/exit.ts";

const STATUS_WIDTH = Math.max(
  ...EXIT_STATUSES.map(({ status }) => String(status).length + 2)
);

export const styleTitle = boldWhereColoured;

export const TOP_LEVEL_EPILOGUE = [
  "",
  styleTitle("Exit statuses:"),
  ...EXIT_STATUSES.map(
    ({ meaning, status }) =>
      `  ${String(status).padEnd(STATUS_WIDTH)}${meaning}`
  ),
  "",
  styleTitle("JSON:"),
  "  With --json, pacca prints one JSON document on stdout. README.md shows",
  "  the result of each command.",
  "",
  "Run `pacca help <command>` or `pacca <command> --help` for one command.",
].join("\n");

export const commandEpilogue = (changes: readonly string[], example: string) =>
  [
    "",
    styleTitle("What it changes:"),
    ...changes.map((line) => `  ${line}`),
    "",
    styleTitle("Example:"),
    `  ${example}`,
  ].join("\n");
