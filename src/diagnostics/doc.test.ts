import { readFileSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vite-plus/test";

import { renderDiagnosticsDoc } from "./doc.ts";

describe("docs/diagnostics.md", () => {
  it("is what the catalog generates; run `vp run diagnostics-doc` after changing the catalog", () => {
    const committed = readFileSync(
      path.join(import.meta.dirname, "../../docs/diagnostics.md"),
      "utf-8"
    );

    expect(committed).toBe(renderDiagnosticsDoc());
  });
});
