import { describe, expect, it } from "vite-plus/test";

import { parseJson } from "./json.ts";

describe(parseJson, () => {
  it("gives the value of JSON text", () => {
    expect(parseJson('{"a":[1,"b",null]}')).toStrictEqual({
      ok: true,
      value: { a: [1, "b", null] },
    });
  });

  it.each(["", "{", "not json", '{"a":1}\n{"a":2}'])(
    "gives the error for %j",
    (text) => {
      const parsed = parseJson(text);

      expect(parsed.ok ? parsed.value : parsed.error).toBeInstanceOf(
        SyntaxError
      );
    }
  );
});
