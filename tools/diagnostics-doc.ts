import { writeFileSync } from "node:fs";
import path from "node:path";

import { renderDiagnosticsDoc } from "../src/diagnostics/doc.ts";

writeFileSync(
  path.join(import.meta.dirname, "../docs/diagnostics.md"),
  renderDiagnosticsDoc()
);
