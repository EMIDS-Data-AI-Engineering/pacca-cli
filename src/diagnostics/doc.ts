import { formatDiagnostic } from "nostics";

import { createCatalog, ENTRIES, toDiagnostic } from "./catalog.ts";

const section = (diagnostic: ReturnType<typeof toDiagnostic>) => [
  `## ${diagnostic.code}`,
  "",
  `- Why: ${diagnostic.message}`,
  `- Fix: ${diagnostic.fix ?? ""}`,
  "",
  "Example:",
  "",
  "```text",
  formatDiagnostic(diagnostic),
  "```",
];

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
    ]),
    "",
  ].join("\n");
};
