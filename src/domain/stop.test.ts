import { describe, expect, it } from "vite-plus/test";

import { planStop, STOPPING } from "./stop.ts";

describe(planStop, () => {
  it.each([
    {
      cause: "SIGINT",
      plan: { kind: "wind-down", say: STOPPING, send: "SIGTERM", status: 130 },
    },
    {
      cause: "SIGTERM",
      plan: { kind: "wind-down", say: STOPPING, send: "SIGTERM", status: 143 },
    },
    {
      cause: "stdout-closed",
      plan: { kind: "wind-down", say: null, send: "SIGTERM", status: 141 },
    },
  ] as const)(
    "winds down on the first $cause: says so unless the reader went away, stops each child, and exits with its status",
    ({ cause, plan }) => {
      expect(
        planStop({ cause, ownsTerminal: false, stopping: false })
      ).toStrictEqual(plan);
    }
  );

  it.each([
    {
      cause: "SIGINT",
      plan: { kind: "wind-down", say: null, send: null, status: "child's" },
    },
    {
      cause: "SIGTERM",
      plan: {
        kind: "wind-down",
        say: null,
        send: "SIGTERM",
        status: "child's",
      },
    },
    {
      cause: "stdout-closed",
      plan: { kind: "wind-down", say: null, send: "SIGTERM", status: 141 },
    },
  ] as const)(
    "lets a child that owns the terminal take a Ctrl-C itself, passes SIGTERM on, and stops it when the reader goes away: $cause",
    ({ cause, plan }) => {
      expect(
        planStop({ cause, ownsTerminal: true, stopping: false })
      ).toStrictEqual(plan);
    }
  );

  it.each([
    { cause: "SIGINT", plan: { kind: "exit-now", status: 130 } },
    { cause: "SIGTERM", plan: { kind: "exit-now", status: 143 } },
    { cause: "stdout-closed", plan: { kind: "ignore" } },
  ] as const)(
    "exits at once on a second signal, and ignores the reader going away while it stops: $cause",
    ({ cause, plan }) => {
      expect(
        planStop({ cause, ownsTerminal: false, stopping: true })
      ).toStrictEqual(plan);
    }
  );

  it.each([
    { cause: "SIGINT", plan: { kind: "ignore" } },
    { cause: "SIGTERM", plan: { kind: "pass-on" } },
    { cause: "stdout-closed", plan: { kind: "ignore" } },
  ] as const)(
    "never forces out a child that owns the terminal, and passes each later SIGTERM on: $cause",
    ({ cause, plan }) => {
      expect(
        planStop({ cause, ownsTerminal: true, stopping: true })
      ).toStrictEqual(plan);
    }
  );
});
