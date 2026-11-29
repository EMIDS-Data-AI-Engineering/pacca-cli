import * as fc from "fast-check";
import { describe, expect, it } from "vite-plus/test";

import { parseRepoNames, REPOS, shortName } from "./repos.ts";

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
