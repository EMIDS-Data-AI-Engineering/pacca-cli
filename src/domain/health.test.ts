import { describe, expect, it } from "vite-plus/test";

import type { Json } from "./envelope.ts";
import { parseRows, serviceStates } from "./health.ts";
import type { ContainerRow } from "./health.ts";
import { parseStack } from "./stack.ts";
import type { Checkouts, Stack } from "./stack.ts";

type Fields = Readonly<Record<string, Json>>;

const row = (service: string, state: string, more: Fields = {}) => ({
  ExitCode: 0,
  Health: "",
  Labels: `com.docker.compose.oneoff=False,com.docker.compose.service=${service}`,
  Name: `pacca-control-plane-${service}-1`,
  Service: service,
  State: state,
  ...more,
});

const BACKEND = row("backend", "running");
const POSTGRES = row("postgres", "running", { Health: "healthy" });

const PARSED = [
  {
    exitCode: 0,
    health: null,
    oneOff: false,
    service: "backend",
    state: "running",
  },
  {
    exitCode: 0,
    health: "healthy",
    oneOff: false,
    service: "postgres",
    state: "running",
  },
] satisfies ContainerRow[];

describe(parseRows, () => {
  it.each([
    {
      form: "one object per line",
      text: `${JSON.stringify(BACKEND)}\n${JSON.stringify(POSTGRES)}\n`,
    },
    { form: "one array", text: `${JSON.stringify([BACKEND, POSTGRES])}\n` },
    {
      form: "one array over several lines",
      text: JSON.stringify([BACKEND, POSTGRES], null, 2),
    },
  ])("reads $form", ({ text }) => {
    expect(parseRows(text)).toStrictEqual(PARSED);
  });

  it.each(["", "\n", "  \n"])("reads %j as no rows", (text) => {
    expect(parseRows(text)).toStrictEqual([]);
  });

  it("skips a line that is not a row, and an array item that is not one", () => {
    expect(
      parseRows(
        [
          "WARN[0000] the attribute `version` is obsolete",
          JSON.stringify(BACKEND),
          JSON.stringify({ Service: "", State: "running" }),
          JSON.stringify([{ Service: "mail" }, POSTGRES, 5]),
          JSON.stringify("postgres"),
        ].join("\n")
      )
    ).toStrictEqual(PARSED);
  });

  it.each([
    { fields: { Health: "healthy" }, health: "healthy" },
    { fields: { Health: "unhealthy" }, health: "unhealthy" },
    { fields: { Health: "starting" }, health: "starting" },
    { fields: { Health: "" }, health: null },
    { fields: { Health: "none" }, health: null },
    { fields: { Health: null }, health: null },
    { fields: {}, health: null },
  ])("reads health in $fields as $health", ({ fields, health }) => {
    expect(
      parseRows(
        JSON.stringify({ ...fields, Service: "backend", State: "running" })
      ).map((parsed) => parsed.health)
    ).toStrictEqual([health]);
  });

  it("reads a missing exit code as null, and marks a container that `compose run` made", () => {
    expect(
      parseRows(
        JSON.stringify({
          Labels: "a=b,com.docker.compose.oneoff=True",
          Service: "backend",
          State: "exited",
        })
      )
    ).toStrictEqual([
      {
        exitCode: null,
        health: null,
        oneOff: true,
        service: "backend",
        state: "exited",
      },
    ]);
  });
});

const stackOf = (names: readonly string[]) => {
  const parsed = parseStack(
    JSON.stringify({
      services: Object.fromEntries(
        names.map((name) => [
          name,
          name === "backend"
            ? { build: { context: "/work/pacca-cortex-api/dev" } }
            : { image: name },
        ])
      ),
    })
  );

  if (!parsed.ok) {
    throw new Error("the test's stack does not parse");
  }

  return parsed.stack satisfies Stack;
};

const CHECKOUTS: Checkouts = new Map([
  ["/work/pacca-cortex-api/dev", "pacca-cortex-api"],
]);

const statesOf = (names: readonly string[], rows: readonly Fields[]) =>
  serviceStates(
    stackOf(names),
    parseRows(rows.map((one) => JSON.stringify(one)).join("\n")),
    CHECKOUTS
  );

describe(serviceStates, () => {
  it("gives each service in the config its container's state, health, and exit status, and the repository it builds from", () => {
    expect(
      statesOf(
        ["backend", "mail", "postgres"],
        [
          row("backend", "restarting", { ExitCode: 1 }),
          row("postgres", "running", { Health: "starting" }),
          row("orphan", "running"),
        ]
      )
    ).toStrictEqual([
      {
        exitCode: 1,
        health: null,
        name: "backend",
        repo: "pacca-cortex-api",
        state: "restarting",
        up: false,
      },
      {
        exitCode: null,
        health: null,
        name: "mail",
        repo: null,
        state: "absent",
        up: false,
      },
      {
        exitCode: 0,
        health: "starting",
        name: "postgres",
        repo: null,
        state: "running",
        up: false,
      },
    ]);
  });

  it.each([
    { health: "", up: true },
    { health: "healthy", up: true },
    { health: "unhealthy", up: false },
    { health: "starting", up: false },
  ])(
    "says a running service whose health is '$health' is up: $up",
    ({ health, up }) => {
      expect(
        statesOf(["mail"], [row("mail", "running", { Health: health })]).map(
          (service) => service.up
        )
      ).toStrictEqual([up]);
    }
  );

  it.each(["exited", "restarting", "paused", "created", "dead", "removing"])(
    "says a %s service is not up",
    (state) => {
      expect(
        statesOf(["mail"], [row("mail", state)]).map((service) => service.up)
      ).toStrictEqual([false]);
    }
  );

  it("leaves out a container that `compose run` made, so a leftover one does not hide the service's own", () => {
    expect(
      statesOf(
        ["backend"],
        [
          row("backend", "exited", {
            ExitCode: 2,
            Labels: "com.docker.compose.oneoff=True",
          }),
          row("backend", "running"),
        ]
      ).map(({ state, up }) => ({ state, up }))
    ).toStrictEqual([{ state: "running", up: true }]);
  });

  it("reads a service whose only container `compose run` made as absent", () => {
    expect(
      statesOf(
        ["backend"],
        [
          row("backend", "running", {
            Labels: "com.docker.compose.oneoff=True",
          }),
        ]
      ).map((service) => service.state)
    ).toStrictEqual(["absent"]);
  });

  it("shows the first of a service's containers that is not up, and says the service is up only when all of them are", () => {
    expect(
      statesOf(
        ["mail"],
        [
          row("mail", "running"),
          row("mail", "exited", { ExitCode: 137 }),
          row("mail", "restarting", { ExitCode: 1 }),
        ]
      ).map(({ exitCode, state, up }) => ({ exitCode, state, up }))
    ).toStrictEqual([{ exitCode: 137, state: "exited", up: false }]);
  });
});
