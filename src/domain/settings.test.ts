import * as fc from "fast-check";
import { describe, expect, it } from "vite-plus/test";

import { BranchSchema } from "./branch.ts";
import { readSettings } from "./settings.ts";
import type { Env, SettingFlags } from "./settings.ts";

const NO_FLAGS: SettingFlags = {
  branch: null,
  fallback: null,
  jobs: null,
  use: [],
};

const NOTHING_SAVED = {};

const flags = (given: Partial<SettingFlags>) => ({ ...NO_FLAGS, ...given });

describe(readSettings, () => {
  it("gives the defaults, and no problem, when nothing is set", () => {
    expect(readSettings(NO_FLAGS, {}, NOTHING_SAVED)).toStrictEqual({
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
      readSettings(
        NO_FLAGS,
        {
          COMPOSE_PROJECT_NAME: "",
          PACCA_BRANCH: "",
          PACCA_JOBS: "",
          PACCA_USE: "",
        },
        NOTHING_SAVED
      )
    ).toStrictEqual(readSettings(NO_FLAGS, {}, NOTHING_SAVED));
  });

  it("takes a flag over a variable, and a variable over the default", () => {
    const { settings } = readSettings(
      flags({ jobs: "4" }),
      {
        PACCA_BRANCH: "feature/login",
        PACCA_JOBS: "12",
      },
      NOTHING_SAVED
    );

    expect({ branch: settings.branch, jobs: settings.jobs }).toStrictEqual({
      branch: "feature/login",
      jobs: 4,
    });
  });

  it("takes a saved branch over the default, and a flag or variable over the saved one", () => {
    const saved = {
      branch: BranchSchema.parse("saved-branch"),
      fallback: BranchSchema.parse("saved-fallback"),
    };

    const read = (given: Partial<SettingFlags>, env: Env) => {
      const { branch, fallback } = readSettings(
        flags(given),
        env,
        saved
      ).settings;

      return { branch, fallback };
    };

    expect({
      badVariable: read({}, { PACCA_BRANCH: "-x" }),
      flag: read({ branch: "from-flag" }, { PACCA_BRANCH: "from-variable" }),
      nothingElse: read({}, {}),
      variable: read({}, { PACCA_FALLBACK_BRANCH: "from-variable" }),
    }).toStrictEqual({
      badVariable: { branch: "saved-branch", fallback: "saved-fallback" },
      flag: { branch: "from-flag", fallback: "saved-fallback" },
      nothingElse: { branch: "saved-branch", fallback: "saved-fallback" },
      variable: { branch: "saved-branch", fallback: "from-variable" },
    });
  });

  it("checks a variable that a flag overrides", () => {
    expect(
      readSettings(flags({ jobs: "4" }), { PACCA_JOBS: "zero" }, NOTHING_SAVED)
        .problems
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
          readSettings(flags({ jobs: String(jobs) }), {}, NOTHING_SAVED)
            .settings.jobs
        ).toBe(jobs);
      })
    );
  });

  it.each(["0", "33", "-1", "0x10", " 8", "8.0", "1e1", "", "eight"])(
    "refuses --jobs '%s', naming it as given",
    (jobs) => {
      expect(
        readSettings(flags({ jobs }), {}, NOTHING_SAVED).problems
      ).toStrictEqual([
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
        readSettings(
          NO_FLAGS,
          { PACCA_SKIP_RUNNER_IMAGE: value },
          NOTHING_SAVED
        ).settings.skipRunnerImage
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
    expect(
      readSettings(NO_FLAGS, { [name]: value }, NOTHING_SAVED).problems
    ).toStrictEqual([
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
      readSettings(
        flags({ branch: "feature/", fallback: "main" }),
        {},
        NOTHING_SAVED
      ).problems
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
      readSettings(
        flags({ use: ["synapse-ui=feature/new"] }),
        {
          PACCA_USE: "  pacca-cortex-api=feature/login\tsynapse-ui=dev ",
        },
        NOTHING_SAVED
      ).settings.use
    ).toStrictEqual(
      new Map([
        ["pacca-cortex-api", "feature/login"],
        ["pacca-synapse-ui", "feature/new"],
      ])
    );
  });

  it("names each bad pair, and the reason", () => {
    expect(
      readSettings(
        flags({ use: ["cortex-api", "=dev"] }),
        {
          PACCA_USE: "cortx-api=dev cortex-ui=feature/ ok=",
        },
        NOTHING_SAVED
      ).problems.map(({ name, reason, value }) => ({ name, reason, value }))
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

  it("keeps only the pins for the repositories named, and refuses a --use for another", () => {
    expect(
      readSettings(
        flags({ use: ["cortex-ui=feature/ui", "cortex-api=feature/api"] }),
        { PACCA_USE: "synapse-ui=feature/syn cortex-api=feature/env" },
        NOTHING_SAVED,
        ["pacca-cortex-api"]
      )
    ).toMatchObject({
      problems: [
        {
          code: "PACCA_INVALID_SETTING",
          from: "flag",
          name: "--use",
          reason: { kind: "not-named", repo: "pacca-cortex-ui" },
          value: "cortex-ui=feature/ui",
        },
      ],
      settings: { use: new Map([["pacca-cortex-api", "feature/api"]]) },
    });
  });

  it("keeps a PACCA_USE pin for a named repository that no --use pins", () => {
    expect(
      readSettings(
        NO_FLAGS,
        { PACCA_USE: "cortex-api=feature/env" },
        NOTHING_SAVED,
        ["pacca-cortex-api", "pacca-cortex-ui"]
      )
    ).toMatchObject({
      problems: [],
      settings: { use: new Map([["pacca-cortex-api", "feature/env"]]) },
    });
  });

  it("splits a pair at its first '='", () => {
    expect(
      readSettings(flags({ use: ["cortex-api=a=b"] }), {}, NOTHING_SAVED)
        .problems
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
