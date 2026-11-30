import * as fc from "fast-check";
import { describe, expect, it } from "vite-plus/test";

import {
  checkoutVariables,
  isCheckoutVariable,
  parseRepoNames,
  repoOfVariable,
  REPOS,
  shortName,
  variableOf,
} from "./repos.ts";
import type { RepoName } from "./repos.ts";

const repo = fc.constantFrom(...REPOS);

describe("the repository table", () => {
  it("has thirteen names, each with its own short form", () => {
    expect({
      count: REPOS.length,
      short: new Set(REPOS.map((name) => shortName(name))).size,
    }).toStrictEqual({ count: 13, short: 13 });
  });
});

describe(parseRepoNames, () => {
  it("takes a name with or without its pacca- prefix", () => {
    fc.assert(
      fc.property(repo, fc.boolean(), (name, short) => {
        expect(parseRepoNames([short ? shortName(name) : name])).toStrictEqual({
          names: [name],
          problems: [],
        });
      })
    );
  });

  it("gives the names in table order, each once", () => {
    expect(
      parseRepoNames([
        "agent-runner",
        "pacca-cortex-api",
        "cortex-api",
        "control-plane",
      ]).names
    ).toStrictEqual([
      "pacca-control-plane",
      "pacca-cortex-api",
      "pacca-agent-runner",
    ]);
  });

  it("gives a problem for each unknown name, with the closest form", () => {
    expect(
      parseRepoNames(["cortx-api", "cortex-ui", "pacca-synapse-uii", "xyzzy"])
    ).toStrictEqual({
      names: ["pacca-cortex-ui"],
      problems: [
        {
          closest: "cortex-api",
          code: "PACCA_UNKNOWN_REPO",
          name: "cortx-api",
        },
        {
          closest: "pacca-synapse-ui",
          code: "PACCA_UNKNOWN_REPO",
          name: "pacca-synapse-uii",
        },
        { closest: null, code: "PACCA_UNKNOWN_REPO", name: "xyzzy" },
      ],
    });
  });

  it("knows no name that differs only in case", () => {
    expect(parseRepoNames(["Cortex-API"]).problems).toHaveLength(1);
  });
});

describe(variableOf, () => {
  it("upper-cases the name, turns each - into _, and appends _DIR", () => {
    const names: readonly RepoName[] = [
      "pacca-cortex-api",
      "pacca-control-plane",
      "pacca-connector-work-items",
    ];

    expect(names.map((name) => variableOf(name))).toStrictEqual([
      "PACCA_CORTEX_API_DIR",
      "PACCA_CONTROL_PLANE_DIR",
      "PACCA_CONNECTOR_WORK_ITEMS_DIR",
    ]);
  });

  it("gives a name that isCheckoutVariable takes, for every repository", () => {
    expect(
      REPOS.filter((name) => !isCheckoutVariable(variableOf(name)))
    ).toStrictEqual([]);
  });
});

describe(isCheckoutVariable, () => {
  it.each([
    { name: "PACCA_CORTEX_API_DIR", taken: true },
    { name: "PACCA_NOBODY_DIR", taken: true },
    { name: "PACCA_X_DIR", taken: true },
    { name: "PACCA__DIR", taken: false },
    { name: "PACCA_WORKSPACE", taken: false },
    { name: "PACCA_DIR", taken: false },
    { name: "pacca_cortex_api_dir", taken: false },
    { name: "XPACCA_CORTEX_API_DIR", taken: false },
    { name: "PACCA_CORTEX_API_DIRS", taken: false },
  ])("says $taken for $name", ({ name, taken }) => {
    expect(isCheckoutVariable(name)).toBe(taken);
  });
});

describe(repoOfVariable, () => {
  it("reads back the repository each repository's variable names", () => {
    expect(REPOS.map((name) => repoOfVariable(variableOf(name)))).toStrictEqual(
      REPOS
    );
  });

  it("reads a name the table lacks the same way", () => {
    expect(repoOfVariable("PACCA_NOBODY_ELSE_DIR")).toBe("pacca-nobody-else");
  });
});

describe(checkoutVariables, () => {
  it("gives each linked checkout's variable its path, and leaves out a repository whose link leads nowhere", () => {
    expect(
      checkoutVariables([
        { checkout: "/work/pacca-cortex-api/dev", repo: "pacca-cortex-api" },
        { checkout: null, repo: "pacca-cortex-ui" },
        { checkout: "/elsewhere/plane", repo: "pacca-control-plane" },
      ])
    ).toStrictEqual({
      PACCA_CONTROL_PLANE_DIR: "/elsewhere/plane",
      PACCA_CORTEX_API_DIR: "/work/pacca-cortex-api/dev",
    });
  });
});
