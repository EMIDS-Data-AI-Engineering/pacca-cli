import { describe, expect, it } from "vite-plus/test";

import { linesOf, logsArgs, parseTail, resolveServices } from "./logs.ts";
import type { Checkouts, Stack } from "./stack.ts";

const service = (name: string, context: string | null = null) => ({
  context,
  name,
  command: null,
  database: null,
  envFiles: [],
  mounts: [],
  ports: [],
  volumes: [],
});

const STACK: Stack = {
  services: [
    service("backend", "/work/pacca-cortex-api/dev"),
    service("worker", "/work/pacca-synapse-api/dev"),
    service("synapse_backend", "/work/pacca-synapse-api/dev"),
    service("mail"),
  ],
  volumes: new Map(),
};

const CHECKOUTS: Checkouts = new Map([
  ["/work/pacca-cortex-api/dev", "pacca-cortex-api"],
  ["/work/pacca-synapse-api/dev", "pacca-synapse-api"],
]);

const SERVICES = ["backend", "worker", "synapse_backend", "mail"];

describe(parseTail, () => {
  it.each([
    { text: "0", tail: 0 },
    { text: "5", tail: 5 },
    { text: "0100", tail: 100 },
    { text: "", tail: null },
    { text: "all", tail: null },
    { text: "-5", tail: null },
    { text: "+5", tail: null },
    { text: " 5", tail: null },
    { text: "5.0", tail: null },
    { text: "1e3", tail: null },
    { text: "99999999999999999999", tail: null },
  ])("reads '$text' as $tail", ({ tail, text }) => {
    expect(parseTail(text)).toBe(tail);
  });
});

describe(resolveServices, () => {
  it("takes a service by its name, and a repository's full or short name as the one service built from it, once each in the order named", () => {
    expect(
      resolveServices(
        ["mail", "cortex-api", "backend", "pacca-cortex-api"],
        STACK,
        CHECKOUTS
      )
    ).toStrictEqual({ problems: [], services: ["mail", "backend"] });
  });

  it("takes a service's own name before a repository's", () => {
    const stack: Stack = {
      services: [
        service("cortex-api"),
        service("backend", "/work/pacca-cortex-api/dev"),
      ],
      volumes: new Map(),
    };

    expect(resolveServices(["cortex-api"], stack, CHECKOUTS)).toStrictEqual({
      problems: [],
      services: ["cortex-api"],
    });
  });

  it("reports each name it cannot resolve, with every service in the compose file", () => {
    expect(
      resolveServices(
        ["nosuch", "backend", "infrastructure", "synapse-api", "nosuch"],
        STACK,
        CHECKOUTS
      )
    ).toStrictEqual({
      problems: [
        {
          code: "PACCA_UNKNOWN_SERVICE",
          name: "nosuch",
          reason: { kind: "unknown" },
          services: SERVICES,
        },
        {
          code: "PACCA_UNKNOWN_SERVICE",
          name: "infrastructure",
          reason: { kind: "no-service", repo: "pacca-infrastructure" },
          services: SERVICES,
        },
        {
          code: "PACCA_UNKNOWN_SERVICE",
          name: "synapse-api",
          reason: {
            built: ["worker", "synapse_backend"],
            kind: "several",
            repo: "pacca-synapse-api",
          },
          services: SERVICES,
        },
      ],
      services: ["backend"],
    });
  });

  it("finds no service for a repository whose checkout is no service's build context", () => {
    expect(resolveServices(["cortex-api"], STACK, new Map())).toStrictEqual({
      problems: [
        {
          code: "PACCA_UNKNOWN_SERVICE",
          name: "cortex-api",
          reason: { kind: "no-service", repo: "pacca-cortex-api" },
          services: SERVICES,
        },
      ],
      services: [],
    });
  });
});

describe(linesOf, () => {
  it.each([
    { lines: [], text: "" },
    { lines: ["one"], text: "one\n" },
    { lines: ["one", "two"], text: "one\ntwo" },
    { lines: ["one", "", "three"], text: "one\n\nthree\n" },
    { lines: [""], text: "\n" },
  ])("splits $text into its lines", ({ lines, text }) => {
    expect(linesOf(text)).toStrictEqual(lines);
  });
});

describe(logsArgs, () => {
  it("asks for the tail without colour, and ends its options before the services", () => {
    expect(
      logsArgs({
        follow: false,
        prefix: true,
        services: ["backend", "frontend"],
        since: null,
        tail: 100,
      })
    ).toStrictEqual([
      "logs",
      "--no-color",
      "--tail=100",
      "--",
      "backend",
      "frontend",
    ]);
  });

  it("adds since, follow, and no prefix when asked, each as one word", () => {
    expect(
      logsArgs({
        follow: true,
        prefix: false,
        services: ["backend"],
        since: "-5m",
        tail: 0,
      })
    ).toStrictEqual([
      "logs",
      "--no-color",
      "--tail=0",
      "--since=-5m",
      "--follow",
      "--no-log-prefix",
      "--",
      "backend",
    ]);
  });
});
