import * as z from "zod";

import { BranchSchema } from "./branch.ts";
import type { Branch } from "./branch.ts";
import type { Problem, SettingReason } from "./problems.ts";
import { closestRepo, findRepo } from "./repos.ts";
import type { RepoName } from "./repos.ts";

export type Env = Readonly<Record<string, string | undefined>>;

export interface SettingFlags {
  readonly branch: string | null;
  readonly fallback: string | null;
  readonly jobs: string | null;
  readonly use: readonly string[];
}

export interface SavedSettings {
  readonly branch?: Branch | undefined;
  readonly fallback?: Branch | undefined;
}

interface Given {
  readonly from: "flag" | "variable";
  readonly name: string;
  readonly value: string;
}

const JobsSchema = z
  .string()
  .regex(/^\d+$/u)
  .transform(Number)
  .pipe(z.number().int().min(1).max(32));

const GithubOrgSchema = z.string().regex(/^[A-Za-z0-9][A-Za-z0-9-]*$/u);

const ZeroOrOneSchema = z.enum(["0", "1"]).transform((value) => value === "1");

const ComposeProjectSchema = z.string().regex(/^[a-z0-9][a-z0-9_-]*$/u);

const invalid = ({ from, name, value }: Given, reason: SettingReason) =>
  ({
    code: "PACCA_INVALID_SETTING",
    from,
    name,
    reason,
    value,
  }) satisfies Problem;

const readValue = <Value>(
  schema: z.ZodType<Value, string>,
  reason: SettingReason,
  given: readonly Given[],
  fallback: Value
) => {
  const parsed = given.map((value) => ({
    given: value,
    result: schema.safeParse(value.value),
  }));

  return {
    problems: parsed.flatMap(({ given: value, result }) =>
      result.success ? [] : [invalid(value, reason)]
    ),
    value: parsed.find(({ result }) => result.success)?.result.data ?? fallback,
  };
};

const parsePair = (given: Given) => {
  const at = given.value.indexOf("=");

  if (at <= 0) {
    return { problem: invalid(given, { kind: "pair" }) };
  }

  const typedRepo = given.value.slice(0, at);
  const repo = findRepo(typedRepo);

  if (repo === null) {
    return {
      problem: invalid(given, {
        closest: closestRepo(typedRepo),
        kind: "repo",
      }),
    };
  }

  const branch = BranchSchema.safeParse(given.value.slice(at + 1));

  return branch.success
    ? { pair: [repo, branch.data] as const }
    : { problem: invalid(given, { kind: "pair-branch" }) };
};

const readUse = (given: readonly Given[]) => {
  const parsed = given.map((pair) => parsePair(pair));

  return {
    problems: parsed.flatMap((result) =>
      result.problem === undefined ? [] : [result.problem]
    ),
    value: new Map<RepoName, Branch>(
      parsed.flatMap((result) =>
        result.pair === undefined ? [] : [result.pair]
      )
    ),
  };
};

const flag = (name: string, value: string | null) =>
  value === null ? [] : [{ from: "flag", name, value } as const];

export const readSettings = (
  flags: SettingFlags,
  env: Env,
  saved: SavedSettings
) => {
  const variable = (name: string) => {
    const value = env[name];

    return value === undefined || value === ""
      ? []
      : [{ from: "variable", name, value } as const];
  };

  const branch = readValue(
    BranchSchema,
    { kind: "branch" },
    [...flag("--branch", flags.branch), ...variable("PACCA_BRANCH")],
    saved.branch ?? BranchSchema.parse("dev")
  );

  const fallback = readValue(
    BranchSchema,
    { kind: "branch" },
    [
      ...flag("--fallback", flags.fallback),
      ...variable("PACCA_FALLBACK_BRANCH"),
    ],
    saved.fallback ?? BranchSchema.parse("main")
  );

  const githubOrg = readValue(
    GithubOrgSchema,
    { kind: "github-org" },
    variable("PACCA_GITHUB_ORG"),
    "EMIDS-Data-AI-Engineering"
  );

  const skipRunnerImage = readValue(
    ZeroOrOneSchema,
    { kind: "zero-or-one" },
    variable("PACCA_SKIP_RUNNER_IMAGE"),
    false
  );

  const jobs = readValue<number | null>(
    JobsSchema,
    { kind: "jobs" },
    [...flag("--jobs", flags.jobs), ...variable("PACCA_JOBS")],
    null
  );

  const composeProject = readValue(
    ComposeProjectSchema,
    { kind: "compose-project" },
    variable("COMPOSE_PROJECT_NAME"),
    "pacca-control-plane"
  );

  const use = readUse([
    ...(env.PACCA_USE ?? "")
      .split(/\s+/u)
      .filter((pair) => pair !== "")
      .map(
        (value) => ({ from: "variable", name: "PACCA_USE", value }) as const
      ),
    ...flags.use.map(
      (value) => ({ from: "flag", name: "--use", value }) as const
    ),
  ]);

  return {
    problems: [
      ...branch.problems,
      ...fallback.problems,
      ...use.problems,
      ...githubOrg.problems,
      ...skipRunnerImage.problems,
      ...jobs.problems,
      ...composeProject.problems,
    ],
    settings: {
      branch: branch.value,
      composeProject: composeProject.value,
      fallback: fallback.value,
      githubOrg: githubOrg.value,
      jobs: jobs.value,
      skipRunnerImage: skipRunnerImage.value,
      use: use.value,
    },
  };
};

export type Settings = ReturnType<typeof readSettings>["settings"];
