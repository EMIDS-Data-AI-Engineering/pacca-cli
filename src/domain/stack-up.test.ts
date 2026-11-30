import { describe, expect, it } from "vite-plus/test";

import type { ServiceStatus } from "./results.ts";
import { reasonOf, verdictOf } from "./stack-up.ts";

const service = (
  name: string,
  state: string,
  overrides: Partial<ServiceStatus> = {}
) =>
  ({
    exitCode: state === "absent" ? null : 0,
    health: null,
    name,
    repo: null,
    state,
    up: state === "running",
    ...overrides,
  }) satisfies ServiceStatus;

describe(reasonOf, () => {
  it.each([
    {
      reason: "keeps restarting (exit status 1)",
      service: service("backend", "restarting", { exitCode: 1 }),
    },
    {
      reason: "exited (exit status 137)",
      service: service("backend", "exited", { exitCode: 137 }),
    },
    {
      reason: "exited",
      service: service("backend", "exited", { exitCode: null }),
    },
    { reason: "has no container", service: service("backend", "absent") },
    { reason: "is paused", service: service("backend", "paused") },
    { reason: "is dead", service: service("backend", "dead") },
    {
      reason: "is unhealthy",
      service: service("backend", "running", {
        health: "unhealthy",
        up: false,
      }),
    },
    {
      reason: "is still starting",
      service: service("backend", "running", { health: "starting", up: false }),
    },
  ])("says a service $reason", ({ reason, service: status }) => {
    expect(reasonOf(status)).toBe(reason);
  });
});

describe(verdictOf, () => {
  it("says the stack is up when every service is", () => {
    expect(
      verdictOf([service("backend", "running"), service("mail", "running")])
    ).toStrictEqual({ kind: "up" });
  });

  it("says the stack is not running when no service has a container", () => {
    expect(
      verdictOf([service("backend", "absent"), service("mail", "absent")])
    ).toStrictEqual({ kind: "not-running" });
  });

  it("names each service that is not up, with why, in the config's order", () => {
    expect(
      verdictOf([
        service("backend", "exited", { exitCode: 1 }),
        service("frontend", "running"),
        service("mail", "absent"),
      ])
    ).toStrictEqual({
      kind: "down",
      names: ["backend", "mail"],
      reasons: ["backend exited (exit status 1)", "mail has no container"],
    });
  });
});
