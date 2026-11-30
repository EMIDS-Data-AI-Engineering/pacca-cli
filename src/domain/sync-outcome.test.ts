import { describe, expect, it } from "vite-plus/test";

import { BranchSchema } from "./branch.ts";
import {
  decideTarget,
  howOf,
  inTheWay,
  leftMessage,
  planUpdate,
} from "./sync-outcome.ts";
import type { Target } from "./sync-outcome.ts";

const branch = (name: string) => BranchSchema.parse(name);

const DEV = branch("dev");
const MAIN = branch("main");
const FEATURE = branch("feature/x");

const remote = (onOrigin: readonly string[], local: readonly string[] = []) => {
  const asked: string[] = [];

  return {
    asked,
    hasLocal: async (name: string) => {
      asked.push(`local ${name}`);

      return await Promise.resolve(local.includes(name));
    },
    onOrigin: async (name: string) => {
      asked.push(`origin ${name}`);

      return await Promise.resolve(onOrigin.includes(name));
    },
  };
};

describe(decideTarget, () => {
  it.each([
    {
      expected: { target: { branch: DEV, how: "planned", onOrigin: true } },
      origin: ["dev", "main"],
      name: "the default branch where origin has it",
    },
    {
      expected: { target: { branch: MAIN, how: "fallback", onOrigin: true } },
      origin: ["main"],
      name: "the fallback where origin has no default branch",
    },
    {
      expected: {
        missing: { branch: DEV, reason: { fallback: MAIN, kind: "neither" } },
      },
      origin: ["feature/x"],
      name: "neither when origin has neither",
    },
  ])("takes $name", async ({ expected, origin }) => {
    await expect(
      decideTarget(
        { branch: DEV, fallback: MAIN, pin: null },
        remote(origin, ["dev", "main"])
      )
    ).resolves.toStrictEqual(expected);
  });

  it("takes a pin that origin has, and asks about no other branch", async () => {
    const asked = remote(["dev", "feature/x"]);

    await expect(
      decideTarget({ branch: DEV, fallback: MAIN, pin: FEATURE }, asked)
    ).resolves.toStrictEqual({
      target: { branch: FEATURE, how: "pinned", onOrigin: true },
    });
    expect(asked.asked).toStrictEqual(["origin feature/x"]);
  });

  it("takes a pin that only exists locally", async () => {
    await expect(
      decideTarget(
        { branch: DEV, fallback: MAIN, pin: FEATURE },
        remote(["dev"], ["feature/x"])
      )
    ).resolves.toStrictEqual({
      target: { branch: FEATURE, how: "pinned", onOrigin: false },
    });
  });

  it("calls a pin that exists nowhere missing, and never falls back", async () => {
    await expect(
      decideTarget(
        { branch: DEV, fallback: MAIN, pin: FEATURE },
        remote(["dev", "main"], ["dev"])
      )
    ).resolves.toStrictEqual({
      missing: { branch: FEATURE, reason: { kind: "pinned" } },
    });
  });

  it("stops when origin cannot be asked", async () => {
    const failing = {
      hasLocal: async () => await Promise.resolve(true),
      onOrigin: async () => await Promise.reject(new Error("unreachable")),
    };

    await expect(
      decideTarget({ branch: DEV, fallback: MAIN, pin: null }, failing)
    ).rejects.toThrow("unreachable");
  });
});

const target = (change: Partial<Target> = {}) =>
  ({ branch: DEV, how: "planned", onOrigin: true, ...change }) satisfies Target;

const found = ({
  dirty = false,
  local = true,
  on = "dev",
  origin = true,
}: {
  readonly dirty?: boolean;
  readonly local?: boolean;
  readonly on?: string | null;
  readonly origin?: boolean;
} = {}) => ({ dirty, on, refs: { local, origin } });

describe(planUpdate, () => {
  it.each([
    { expected: "fast-forward", state: found(), name: "a local branch" },
    { expected: "track", state: found({ local: false }), name: "none" },
    {
      expected: "no-origin-ref",
      state: found({ origin: false }),
      name: "no origin ref",
    },
    { expected: "leave", state: found({ dirty: true }), name: "changes" },
    {
      expected: "leave",
      state: found({ dirty: true, on: "feature/y" }),
      name: "changes on another branch",
    },
    {
      expected: "leave",
      state: found({ dirty: true, origin: false }),
      name: "changes and no origin ref",
    },
  ])("for a branch on origin, with $name: $expected", ({ expected, state }) => {
    expect(planUpdate(target(), state)).toBe(expected);
  });

  it.each([
    { expected: "switch", state: found({ on: "dev" }) },
    { expected: "switch", state: found({ on: "feature/x" }) },
    { expected: "keep", state: found({ dirty: true, on: "feature/x" }) },
    { expected: "leave", state: found({ dirty: true, on: "dev" }) },
  ])(
    "for a pin only local, from $state.on, dirty $state.dirty: $expected",
    ({ expected, state }) => {
      expect(
        planUpdate(
          target({ branch: FEATURE, how: "pinned", onOrigin: false }),
          state
        )
      ).toBe(expected);
    }
  );
});

describe(howOf, () => {
  it("keeps whether a pin is on origin, and only for a pin", () => {
    expect([
      howOf(target()),
      howOf(target({ branch: MAIN, how: "fallback" })),
      howOf(target({ how: "pinned", onOrigin: false })),
    ]).toStrictEqual([
      { kind: "planned" },
      { kind: "fallback" },
      { kind: "pinned", onOrigin: false },
    ]);
  });
});

describe(leftMessage, () => {
  it.each([
    {
      expected:
        "pacca-cortex-api: has uncommitted changes, on 'dev' but not fast-forwarded",
      left: { branch: "dev", cause: "uncommitted" },
    },
    {
      expected:
        "pacca-cortex-api: has uncommitted changes, left on 'feature/y', not 'dev'",
      left: { branch: "feature/y", cause: "uncommitted" },
    },
    {
      expected:
        "pacca-cortex-api: has uncommitted changes, left with no branch checked out, not 'dev'",
      left: { branch: null, cause: "uncommitted" },
    },
    {
      expected:
        "pacca-cortex-api: local 'dev' has diverged from origin/dev, left as is",
      left: { branch: "dev", cause: "diverged" },
    },
  ] as const)("$expected", ({ expected, left }) => {
    expect(
      leftMessage({ ...left, repo: "pacca-cortex-api", target: DEV })
    ).toBe(expected);
  });
});

describe(inTheWay, () => {
  it("allows .pacca, .ignore, and directories named after repositories", () => {
    expect(
      inTheWay([
        { isDirectory: true, name: ".pacca" },
        { isDirectory: false, name: ".ignore" },
        { isDirectory: true, name: "pacca-cortex-api" },
        { isDirectory: true, name: "pacca-agent-runner" },
      ])
    ).toStrictEqual([]);
  });

  it("names every other entry, in order, a file named after a repository and a short name included", () => {
    expect(
      inTheWay([
        { isDirectory: true, name: "notes" },
        { isDirectory: false, name: "pacca-cortex-api" },
        { isDirectory: true, name: "cortex-ui" },
        { isDirectory: false, name: ".DS_Store" },
        { isDirectory: true, name: ".pacca" },
      ])
    ).toStrictEqual([".DS_Store", "cortex-ui", "notes", "pacca-cortex-api"]);
  });
});
