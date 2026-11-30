import type { ProblemCode } from "../domain/problems.ts";
import { plainStyles } from "../domain/styles.ts";
import { TOOLS } from "../domain/tools.ts";
import { createCatalog, ENTRIES, toDiagnostic } from "./catalog.ts";
import { renderDiagnostic } from "./report.ts";

const section = (diagnostic: ReturnType<typeof toDiagnostic>) => [
  `## ${diagnostic.code}`,
  "",
  `- Why: ${diagnostic.message}`,
  `- Fix: ${diagnostic.fix ?? ""}`,
  "",
  "Example:",
  "",
  "```text",
  renderDiagnostic(diagnostic, plainStyles),
  "```",
];

const MORE: Partial<Record<ProblemCode, readonly string[]>> = {
  PACCA_TOOL_MISSING: [
    "",
    "| Tool | What in pacca needs it | Install page |",
    "| --- | --- | --- |",
    ...Object.entries(TOOLS).map(
      ([tool, { install, neededBy }]) =>
        `| \`${tool}\` | ${neededBy} | <${install}> |`
    ),
  ],
};

export const renderDiagnosticsDoc = () => {
  const catalog = createCatalog();

  return [
    "<!-- Generated from src/diagnostics/catalog.ts. `vp test` rewrites it when it is out of date. Do not edit it by hand. -->",
    "",
    "# pacca error codes",
    "",
    "Each section is one code that pacca prints when a run ends with an error. pacca links each error to its section.",
    ...Object.values(ENTRIES).flatMap(({ example }) => [
      "",
      ...section(toDiagnostic(catalog, example)),
      ...(MORE[example.code] ?? []),
    ]),
    "",
  ].join("\n");
};
