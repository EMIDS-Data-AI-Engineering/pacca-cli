import { describe, expect, it } from "vite-plus/test";

import type { ConfigReason } from "../domain/problems.ts";
import { parseConfig } from "./saved.ts";

const FILE = "/home/u/.config/pacca/config.json";

const invalid = (reason: ConfigReason) => ({
  code: "PACCA_INVALID_CONFIG",
  file: FILE,
  reason,
});

describe(parseConfig, () => {
  it("reads a workspace, a branch, and a fallback", () => {
    expect(
      parseConfig(
        FILE,
        JSON.stringify({
          branch: "feature/login",
          fallback: "main",
          workspace: "/work/pacca",
        })
      )
    ).toStrictEqual({
      problems: [],
      saved: {
        branch: "feature/login",
        fallback: "main",
        workspace: "/work/pacca",
      },
    });
  });

  it("takes every key as optional", () => {
    expect(parseConfig(FILE, "{}")).toStrictEqual({ problems: [], saved: {} });
  });

  it("names every bad value and unknown key, and gives no saved value", () => {
    expect(
      parseConfig(
        FILE,
        JSON.stringify({
          branch: "a..b",
          colour: "red",
          fallback: 5,
          size: [1],
          workspace: "relative/dir",
        })
      )
    ).toStrictEqual({
      problems: [
        invalid({
          expected: "branch",
          json: '"a..b"',
          key: "branch",
          kind: "bad-value",
        }),
        invalid({
          expected: "branch",
          json: "5",
          key: "fallback",
          kind: "bad-value",
        }),
        invalid({
          expected: "absolute-path",
          json: '"relative/dir"',
          key: "workspace",
          kind: "bad-value",
        }),
        invalid({ json: '"red"', key: "colour", kind: "unknown-key" }),
        invalid({ json: "[1]", key: "size", kind: "unknown-key" }),
      ],
      saved: {},
    });
  });

  it.each(['""', "null", "1"])("refuses a workspace of %s", (json) => {
    expect(parseConfig(FILE, `{"workspace": ${json}}`).problems).toStrictEqual([
      invalid({
        json,
        expected: "absolute-path",
        key: "workspace",
        kind: "bad-value",
      }),
    ]);
  });

  it.each(["[]", '"/work/pacca"', "null", "5"])(
    "refuses %s, which is not an object",
    (json) => {
      expect(parseConfig(FILE, json)).toStrictEqual({
        problems: [invalid({ json, kind: "not-object" })],
        saved: {},
      });
    }
  );

  it.each(["", "{", "{'branch': 'dev'}", '{"branch": "dev",}'])(
    "refuses %j, which is not JSON, with the parser's error as the cause",
    (text) => {
      const { problems, saved } = parseConfig(FILE, text);

      expect({
        causes: problems.map(({ cause }) => cause instanceof SyntaxError),
        reasons: problems.map(({ reason }) => reason),
        saved,
      }).toStrictEqual({
        causes: [true],
        reasons: [{ kind: "not-json" }],
        saved: {},
      });
    }
  );
});
