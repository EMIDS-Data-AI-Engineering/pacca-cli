import * as fc from "fast-check";
import { describe, expect, it } from "vite-plus/test";

import { readSettings } from "./settings.ts";
import type { SettingFlags } from "./settings.ts";

const NO_FLAGS: SettingFlags = {
  branch: null,
  fallback: null,
  jobs: null,
  use: [],
};

const flags = (given: Partial<SettingFlags>) => ({ ...NO_FLAGS, ...given });

describe(readSettings, () => {
  it("gives the defaults, and no problem, when nothing is set", () => {
    expect(readSettings(NO_FLAGS, {})).toStrictEqual({
      problems: [],
      settings: {
        branch: "dev",
        composeProject: "pacca-control-plane",
        fallback: "main",
        githubOrg: "EMIDS-Data-AI-Engineering",
        jobs: null,
        skipRunnerImage: false,
        use: new Map(),
      },
    });
  });

  it("treats a variable set to an empty string as unset", () => {
    expect(
      readSettings(NO_FLAGS, {
        COMPOSE_PROJECT_NAME: "",
        PACCA_BRANCH: "",
        PACCA_JOBS: "",
        PACCA_USE: "",
      })
    ).toStrictEqual(readSettings(NO_FLAGS, {}));
  });

  it("takes a flag over a variable, and a variable over the default", () => {
    const { settings } = readSettings(flags({ jobs: "4" }), {
      PACCA_BRANCH: "feature/login",
      PACCA_JOBS: "12",
    });

    expect({ branch: settings.branch, jobs: settings.jobs }).toStrictEqual({
      branch: "feature/login",
      jobs: 4,
    });
  });

  it("checks a variable that a flag overrides", () => {
    expect(
      readSettings(flags({ jobs: "4" }), { PACCA_JOBS: "zero" }).problems
    ).toStrictEqual([
      {
        code: "PACCA_INVALID_SETTING",
        from: "variable",
        name: "PACCA_JOBS",
        reason: { kind: "jobs" },
        value: "zero",
      },
    ]);
  });

  it("takes every whole number from 1 to 32 as jobs", () => {
    fc.assert(
      fc.property(fc.integer({ max: 32, min: 1 }), (jobs) => {
        expect(
          readSettings(flags({ jobs: String(jobs) }), {}).settings.jobs
        ).toBe(jobs);
      })
    );
  });

  it.each(["0", "33", "-1", "0x10", " 8", "8.0", "1e1", "", "eight"])(
    "refuses --jobs '%s', naming it as given",
    (jobs) => {
      expect(readSettings(flags({ jobs }), {}).problems).toStrictEqual([
        {
          code: "PACCA_INVALID_SETTING",
          from: "flag",
          name: "--jobs",
          reason: { kind: "jobs" },
          value: jobs,
        },
      ]);
    }
  );

  it.each([
    { expected: true, value: "1" },
    { expected: false, value: "0" },
  ])(
    "reads PACCA_SKIP_RUNNER_IMAGE '$value' as $expected",
    ({ expected, value }) => {
      expect(
        readSettings(NO_FLAGS, { PACCA_SKIP_RUNNER_IMAGE: value }).settings
          .skipRunnerImage
      ).toBe(expected);
    }
  );

  it.each([
    { name: "PACCA_SKIP_RUNNER_IMAGE", reason: "zero-or-one", value: "true" },
    { name: "PACCA_GITHUB_ORG", reason: "github-org", value: "-org" },
    { name: "PACCA_GITHUB_ORG", reason: "github-org", value: "my_org" },
    { name: "COMPOSE_PROJECT_NAME", reason: "compose-project", value: "Pacca" },
    { name: "COMPOSE_PROJECT_NAME", reason: "compose-project", value: "_x" },
    { name: "PACCA_BRANCH", reason: "branch", value: "-x" },
    { name: "PACCA_FALLBACK_BRANCH", reason: "branch", value: "a..b" },
  ])("refuses $name '$value'", ({ name, reason, value }) => {
    expect(readSettings(NO_FLAGS, { [name]: value }).problems).toStrictEqual([
      {
        code: "PACCA_INVALID_SETTING",
        from: "variable",
        reason: { kind: reason },
        name,
        value,
      },
    ]);
  });

  it("checks setup's --branch and --fallback as branches", () => {
    expect(
      readSettings(flags({ branch: "feature/", fallback: "main" }), {}).problems
    ).toStrictEqual([
      {
        code: "PACCA_INVALID_SETTING",
        from: "flag",
        name: "--branch",
        reason: { kind: "branch" },
        value: "feature/",
      },
    ]);
  });
});

describe("--use and PACCA_USE", () => {
  it("reads space-separated pairs, and a --use wins for its repository", () => {
    expect(
      readSettings(flags({ use: ["synapse-ui=feature/new"] }), {
        PACCA_USE: "  pacca-cortex-api=feature/login\tsynapse-ui=dev ",
      }).settings.use
    ).toStrictEqual(
      new Map([
        ["pacca-cortex-api", "feature/login"],
        ["pacca-synapse-ui", "feature/new"],
      ])
    );
  });

  it("names each bad pair, and the reason", () => {
    expect(
      readSettings(flags({ use: ["cortex-api", "=dev"] }), {
        PACCA_USE: "cortx-api=dev cortex-ui=feature/ ok=",
      }).problems.map(({ name, reason, value }) => ({ name, reason, value }))
    ).toStrictEqual([
      {
        name: "PACCA_USE",
        reason: { closest: "cortex-api", kind: "repo" },
        value: "cortx-api=dev",
      },
      {
        name: "PACCA_USE",
        reason: { kind: "pair-branch" },
        value: "cortex-ui=feature/",
      },
      {
        name: "PACCA_USE",
        reason: { closest: null, kind: "repo" },
        value: "ok=",
      },
      { name: "--use", reason: { kind: "pair" }, value: "cortex-api" },
      { name: "--use", reason: { kind: "pair" }, value: "=dev" },
    ]);
  });

  it("splits a pair at its first '='", () => {
    expect(
      readSettings(flags({ use: ["cortex-api=a=b"] }), {}).problems
    ).toStrictEqual([
      {
        code: "PACCA_INVALID_SETTING",
        from: "flag",
        name: "--use",
        reason: { kind: "pair-branch" },
        value: "cortex-api=a=b",
      },
    ]);
  });
});
