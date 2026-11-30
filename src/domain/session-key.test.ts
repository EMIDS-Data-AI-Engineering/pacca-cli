import { describe, expect, it } from "vite-plus/test";

import { sessionKeyNeed } from "./session-key.ts";
import type { Stack } from "./stack.ts";

const SIGNING = "/w/pacca-control-plane/dev/.env.session-signing";
const VERIFY = "/w/pacca-control-plane/dev/.env.session-verify";

const reading = (...paths: readonly string[]) =>
  ({
    services: [
      {
        command: null,
        context: null,
        envFiles: paths.map((path) => ({ path, required: false })),
        name: "backend",
        ports: [],
      },
      { command: null, context: null, envFiles: [], name: "mail", ports: [] },
    ],
  }) satisfies Stack;

const keys = (signing: boolean, verify: boolean) => [
  { exists: signing, path: SIGNING },
  { exists: verify, path: VERIFY },
];

describe(sessionKeyNeed, () => {
  it("needs the script when the config reads a key file and some key file is missing, naming each missing one", () => {
    expect([
      sessionKeyNeed(reading(SIGNING, "/w/.env"), keys(false, false)),
      sessionKeyNeed(reading(SIGNING), keys(true, false)),
    ]).toStrictEqual([
      { kind: "missing", missing: [SIGNING, VERIFY] },
      { kind: "missing", missing: [VERIFY] },
    ]);
  });

  it("needs no script when every key file exists", () => {
    expect(sessionKeyNeed(reading(VERIFY), keys(true, true))).toStrictEqual({
      kind: "present",
    });
  });

  it("needs no script when the config reads no key file, even one of the same name elsewhere", () => {
    expect([
      sessionKeyNeed(reading(), keys(false, false)),
      sessionKeyNeed(
        reading("/elsewhere/.env.session-signing"),
        keys(false, false)
      ),
    ]).toStrictEqual([{ kind: "not-read" }, { kind: "not-read" }]);
  });
});
