import { lines, quotedWord } from "./format.ts";
import type { Problem } from "./problems.ts";
import { TOOLS } from "./tools.ts";

/** The line that makes a launcher pacca's. */
export const LAUNCHER_MARKER =
  "# Made by `pacca setup`; `pacca setup --remove` takes it away.";

/** How many bytes from the start of a launcher may hold the marker. */
export const MARKER_WITHIN = 512;

/** The oldest Node major that can run pacca. */
export const OLDEST_NODE = 26;

export const NEEDS_NODE = `pacca needs Node ${OLDEST_NODE} or later`;

export const INSTALL_NODE = `install Node ${OLDEST_NODE} or later (${TOOLS.node.install}) and put it first on PATH`;

const VERSION_SLOT = "\u{E000}version\u{E000}";

const NODE = quotedWord("node");

const EXEC_LINE = /^exec 'node' (?<entry>'(?:[^']|'\\'')*') "\$@"$/mu;

type NodeUnusable = Problem<"PACCA_NODE_UNUSABLE">;

const printfFormat = (text: string, slot: string | null = null) => {
  const escaped = text
    .replaceAll("\\", "\\\\")
    .replaceAll("%", "%%")
    .replaceAll("\n", "\\n");

  return quotedWord(
    `${slot === null ? escaped : escaped.replace(slot, "%s")}\\n`
  );
};

/**
 * The launcher `pacca setup` writes. It runs the `node` that PATH finds on the
 * entry file, after checking that node is there and new enough, and it prints
 * pacca's own error, as `describe` renders it, when either check fails.
 */
export const launcherText = ({
  describe,
  entry,
}: {
  readonly describe: (problem: NodeUnusable) => string;
  readonly entry: string;
}) => {
  const missing = printfFormat(
    describe({ code: "PACCA_NODE_UNUSABLE", reason: { kind: "missing" } })
  );

  const old = printfFormat(
    describe({
      code: "PACCA_NODE_UNUSABLE",
      reason: { kind: "old", version: VERSION_SLOT },
    }),
    VERSION_SLOT
  );

  return lines([
    "#!/bin/sh",
    LAUNCHER_MARKER,
    `if ! command -v ${NODE} >/dev/null 2>&1; then`,
    `  printf ${missing} >&2`,
    "  exit 1",
    "fi",
    `pacca_node_version=$(${NODE} --version 2>/dev/null)`,
    // oxlint-disable-next-line no-template-curly-in-string -- sh parameter expansion, not a template
    "pacca_node_major=${pacca_node_version#v}",
    // oxlint-disable-next-line no-template-curly-in-string -- sh parameter expansion, not a template
    "pacca_node_major=${pacca_node_major%%.*}",
    'case "$pacca_node_major" in',
    "'' | *[!0-9]*) ;;",
    "*)",
    `  if [ "$pacca_node_major" -lt ${OLDEST_NODE} ]; then`,
    `    printf ${old} "$pacca_node_version" >&2`,
    "    exit 1",
    "  fi",
    "  ;;",
    "esac",
    `exec ${NODE} ${quotedWord(entry)} "$@"`,
  ]);
};

/**
 * Whether the start of a file holds the marker as one of its lines. The last
 * line counts only when it ends there, at the end of the file or a newline,
 * because otherwise the start cuts it short.
 */
export const isMarked = (start: string, lastLineEnds: boolean) => {
  const found = start.split("\n");

  return (lastLineEnds ? found : found.slice(0, -1)).includes(LAUNCHER_MARKER);
};

/** The entry file a launcher `pacca setup` wrote runs, or null. */
export const launcherEntry = (text: string) => {
  const quoted = EXEC_LINE.exec(text)?.groups?.entry;

  return quoted === undefined
    ? null
    : quoted.slice(1, -1).replaceAll(String.raw`'\''`, "'");
};
