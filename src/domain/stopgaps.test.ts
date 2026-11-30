import { describe, expect, it } from "vite-plus/test";

import type { Checkouts, StackService } from "./stack.ts";
import { planStopgaps, STOPGAPS, stopgapNotes } from "./stopgaps.ts";
import type { AppliedStopgap } from "./stopgaps.ts";

const API = "/work/pacca-cortex-api/dev";
const UI = "/work/pacca-cortex-ui/dev";

const CHECKOUTS: Checkouts = new Map([
  [API, "pacca-cortex-api"],
  [UI, "pacca-cortex-ui"],
]);

const service = (
  name: string,
  context: string | null,
  command: string[] | null
) =>
  ({
    command,
    context,
    name,
    database: null,
    envFiles: [],
    mounts: [],
    ports: [],
    volumes: [],
  }) satisfies StackService;

const RELOADING = ["uvicorn", "main:app", "--port", "8081", "--reload"];

const APPLIED = {
  because: "pacca-cortex-api's uvicorn refuses it (SYN-312)",
  flag: "--reload",
  repo: "pacca-cortex-api",
  service: "backend",
} satisfies AppliedStopgap;

describe(planStopgaps, () => {
  it("gives a service built from the repository its command without the flag", () => {
    expect(
      planStopgaps(
        [service("backend", API, RELOADING), service("mail", null, null)],
        CHECKOUTS
      )
    ).toStrictEqual({
      applied: [APPLIED],
      override: `${JSON.stringify({
        services: {
          backend: { command: ["uvicorn", "main:app", "--port", "8081"] },
        },
      })}\n`,
    });
  });

  it.each([
    {
      name: "a command without the flag",
      services: [service("backend", API, ["uvicorn", "main:app"])],
    },
    { name: "no command", services: [service("backend", API, null)] },
    {
      name: "the flag on a service built from another repository",
      services: [service("frontend", UI, ["vite", "--reload"])],
    },
    {
      name: "the flag on an image",
      services: [service("worker", null, ["uvicorn", "--reload"])],
    },
    {
      name: "the flag inside a word",
      services: [service("backend", API, ["uvicorn", "--reload-dir=src"])],
    },
  ])("applies nothing to $name", ({ services }) => {
    expect(planStopgaps(services, CHECKOUTS)).toStrictEqual({
      applied: [],
      override: null,
    });
  });

  it("applies to every service built from the repository, and drops every word that is the flag", () => {
    const { applied, override } = planStopgaps(
      [
        service("backend", API, RELOADING),
        service("worker", API, ["arq", "--reload", "worker", "--reload"]),
      ],
      CHECKOUTS
    );

    expect({ applied, override }).toStrictEqual({
      applied: [APPLIED, { ...APPLIED, service: "worker" }],
      override: `${JSON.stringify({
        services: {
          backend: { command: ["uvicorn", "main:app", "--port", "8081"] },
          worker: { command: ["arq", "worker"] },
        },
      })}\n`,
    });
  });

  it("drops the flags of two stopgaps on one service in one command", () => {
    const stopgaps = [
      ...STOPGAPS,
      { because: "it says so", flag: "--debug", repo: "pacca-cortex-api" },
    ] as const;

    const { override } = planStopgaps(
      [service("backend", API, [...RELOADING, "--debug"])],
      CHECKOUTS,
      stopgaps
    );

    expect(override).toBe(
      `${JSON.stringify({
        services: {
          backend: { command: ["uvicorn", "main:app", "--port", "8081"] },
        },
      })}\n`
    );
  });
});

describe(stopgapNotes, () => {
  it("says what changed and where the real fix belongs", () => {
    expect(stopgapNotes(APPLIED)).toStrictEqual([
      "backend runs without --reload, because pacca-cortex-api's uvicorn refuses it (SYN-312)",
      "the real fix is to drop --reload from backend's command in pacca-control-plane's docker-compose.yml",
    ]);
  });
});
