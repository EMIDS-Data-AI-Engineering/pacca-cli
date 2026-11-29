import { describe, expect, it } from "vite-plus/test";

import { createCatalog, ENTRIES, toDiagnostic } from "./catalog.ts";

const catalog = createCatalog();

const breaksVoice = (text: string) =>
  /^\p{Lu}/u.test(text) || text.endsWith(".");

describe("catalog", () => {
  it.each(Object.values(ENTRIES))(
    "$example.code: why and fix start in lower case, with no full stop",
    ({ example }) => {
      const { fix = "", message } = toDiagnostic(catalog, example);

      expect([message, fix].filter(breaksVoice)).toStrictEqual([]);
    }
  );
});
