import { describe, expect, it } from "vite-plus/test";

import {
  pathFaults,
  readsCheckoutVariables,
  unknownVariables,
} from "./compose-check.ts";
import type { RepoPlace } from "./compose-check.ts";
import type { StackService } from "./stack.ts";

const service = (
  name: string,
  { context = null, mounts = [] }: Partial<StackService> = {}
) =>
  ({
    context,
    mounts,
    name,
    command: null,
    database: null,
    envFiles: [],
    ports: [],
    volumes: [],
  }) satisfies StackService;

const API: RepoPlace = {
  checkout: "/work/pacca-cortex-api/dev",
  dir: "/work/pacca-cortex-api",
  repo: "pacca-cortex-api",
};

const UI: RepoPlace = {
  checkout: null,
  dir: "/work/pacca-cortex-ui",
  repo: "pacca-cortex-ui",
};

const PLANE: RepoPlace = {
  checkout: "/work/pacca-control-plane",
  dir: "/work/pacca-control-plane",
  repo: "pacca-control-plane",
};

const PLACES = [API, UI, PLANE];

describe(unknownVariables, () => {
  it("names each checkout variable whose repository the table lacks, and nothing else", () => {
    expect(
      unknownVariables([
        "PACCA_CORTEX_API_DIR",
        "PACCA_NOBODY_DIR",
        "POSTGRES_PASSWORD",
        "PACCA_WORKSPACE",
      ])
    ).toStrictEqual([{ repo: "pacca-nobody", variable: "PACCA_NOBODY_DIR" }]);
  });
});

describe(readsCheckoutVariables, () => {
  it.each([
    { reads: true, variables: ["POSTGRES_PASSWORD", "PACCA_CORTEX_API_DIR"] },
    { reads: false, variables: ["POSTGRES_PASSWORD"] },
    { reads: false, variables: [] },
  ])("says $reads for $variables", ({ reads, variables }) => {
    expect(readsCheckoutVariables(variables)).toBe(reads);
  });
});

describe(pathFaults, () => {
  it("passes paths in the linked checkouts, paths outside every repository's directory, and contexts that are not paths", () => {
    expect(
      pathFaults(
        [
          service("backend", {
            context: "/work/pacca-cortex-api/dev",
            mounts: ["/work/pacca-cortex-api/dev/app", "/var/run/docker.sock"],
          }),
          service("proxy", { context: "/work/pacca-control-plane/proxy" }),
          service("remote", { context: "https://github.com/o/r.git" }),
          service("mail"),
        ],
        PLACES,
        new Set()
      )
    ).toStrictEqual([]);
  });

  it("names a build context and a mount in a repository's directory but outside its checkout", () => {
    expect(
      pathFaults(
        [
          service("backend", {
            context: "/work/pacca-cortex-api",
            mounts: ["/work/pacca-cortex-api/feature_x"],
          }),
        ],
        PLACES,
        new Set()
      )
    ).toStrictEqual([
      {
        kind: "outside",
        path: "/work/pacca-cortex-api",
        place: API,
        service: "backend",
        what: "build context",
      },
      {
        kind: "outside",
        path: "/work/pacca-cortex-api/feature_x",
        place: API,
        service: "backend",
        what: "mount",
      },
    ]);
  });

  it("names a path in the directory of a repository whose link leads nowhere", () => {
    expect(
      pathFaults(
        [service("frontend", { context: "/work/pacca-cortex-ui/dev" })],
        PLACES,
        new Set()
      )
    ).toStrictEqual([
      {
        kind: "outside",
        path: "/work/pacca-cortex-ui/dev",
        place: UI,
        service: "frontend",
        what: "build context",
      },
    ]);
  });

  it("names a build context that is not a directory, once, as outside when it is both", () => {
    expect(
      pathFaults(
        [
          service("backend", { context: "/work/pacca-cortex-api/gone" }),
          service("proxy", { context: "/work/pacca-control-plane/gone" }),
        ],
        PLACES,
        new Set([
          "/work/pacca-cortex-api/gone",
          "/work/pacca-control-plane/gone",
        ])
      )
    ).toStrictEqual([
      {
        kind: "outside",
        path: "/work/pacca-cortex-api/gone",
        place: API,
        service: "backend",
        what: "build context",
      },
      {
        kind: "missing",
        path: "/work/pacca-control-plane/gone",
        service: "proxy",
      },
    ]);
  });

  it("does not take a sibling whose name starts with a repository's name for that repository", () => {
    expect(
      pathFaults(
        [service("backend", { context: "/work/pacca-cortex-api-old" })],
        PLACES,
        new Set()
      )
    ).toStrictEqual([]);
  });
});
