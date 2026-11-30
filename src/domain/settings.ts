import * as z from "zod";

import { BranchSchema } from "./branch.ts";
import type { Branch } from "./branch.ts";
import type { Problem, SettingReason } from "./problems.ts";
import { closestRepo, findRepo } from "./repos.ts";
import type { RepoName } from "./repos.ts";

export type Env = Readonly<Record<string, string | undefined>>;

export const DEFAULT_JOBS = { fetch: 8, install: 3 } as const;

/** How many repositories a local read, such as `status`, reads at once. */
export const LOCAL_READS = 8;

export const VARIABLES = {
  PACCA_WORKSPACE: { default: "none", meaning: "the workspace, after -C" },
  PACCA_BRANCH: { default: "dev", meaning: "the branch to run" },
  PACCA_FALLBACK_BRANCH: {
    default: "main",
    meaning: "the branch to use where origin has no PACCA_BRANCH",
  },
  PACCA_USE: {
    default: "none",
    meaning:
      "'repo=branch ...', the same as one --use per pair. A --use for the same repository wins.",
  },
  PACCA_GITHUB_ORG: {
    default: "EMIDS-Data-AI-Engineering",
    meaning: "the GitHub organisation to clone from",
  },
  PACCA_SKIP_RUNNER_IMAGE: {
    default: "0",
    meaning: "1 skips the runner image. Only 0 and 1 are valid.",
  },
  PACCA_JOBS: {
    default: `${DEFAULT_JOBS.fetch} to fetch, ${DEFAULT_JOBS.install} to install`,
    meaning:
      "how many repositories to fetch, or installs to run, at once: 1 to 32. --jobs wins.",
  },
  COMPOSE_PROJECT_NAME: {
    default: "pacca-control-plane",
    meaning: "the compose project",
  },
} as const;

type VariableName = keyof typeof VARIABLES;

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

const readValue = <
  Schema extends z.ZodType<unknown, string>,
  Fallback = z.output<Schema>,
>(
  schema: Schema,
  reason: SettingReason,
  given: readonly Given[],
  fallback: Fallback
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

const readUse = (given: readonly Given[], named: readonly RepoName[]) => {
  const problems: Problem<"PACCA_INVALID_SETTING">[] = [];
  const pins = new Map<RepoName, Branch>();

  for (const pair of given) {
    const result = parsePair(pair);

    if (result.problem === undefined) {
      const [repo, branch] = result.pair;

      if (named.length === 0 || named.includes(repo)) {
        pins.set(repo, branch);
      } else if (pair.from === "flag") {
        problems.push(invalid(pair, { kind: "not-named", repo }));
      }
    } else {
      problems.push(result.problem);
    }
  }

  return { problems, value: pins };
};

const flag = (name: string, value: string | null) =>
  value === null ? [] : [{ from: "flag", name, value } as const];

export const readSettings = (
  flags: SettingFlags,
  env: Env,
  saved: SavedSettings,
  named: readonly RepoName[] = []
) => {
  const variable = (name: VariableName) => {
    const value = env[name];

    return value === undefined || value === ""
      ? []
      : [{ from: "variable", name, value } as const];
  };

  const branch = readValue(
    BranchSchema,
    { kind: "branch" },
    [...flag("--branch", flags.branch), ...variable("PACCA_BRANCH")],
    saved.branch ?? BranchSchema.parse(VARIABLES.PACCA_BRANCH.default)
  );

  const fallback = readValue(
    BranchSchema,
    { kind: "branch" },
    [
      ...flag("--fallback", flags.fallback),
      ...variable("PACCA_FALLBACK_BRANCH"),
    ],
    saved.fallback ??
      BranchSchema.parse(VARIABLES.PACCA_FALLBACK_BRANCH.default)
  );

  const githubOrg = readValue(
    GithubOrgSchema,
    { kind: "github-org" },
    variable("PACCA_GITHUB_ORG"),
    GithubOrgSchema.parse(VARIABLES.PACCA_GITHUB_ORG.default)
  );

  const skipRunnerImage = readValue(
    ZeroOrOneSchema,
    { kind: "zero-or-one" },
    variable("PACCA_SKIP_RUNNER_IMAGE"),
    ZeroOrOneSchema.parse(VARIABLES.PACCA_SKIP_RUNNER_IMAGE.default)
  );

  const jobs = readValue(
    JobsSchema,
    { kind: "jobs" },
    [...flag("--jobs", flags.jobs), ...variable("PACCA_JOBS")],
    null
  );

  const composeProject = readValue(
    ComposeProjectSchema,
    { kind: "compose-project" },
    variable("COMPOSE_PROJECT_NAME"),
    ComposeProjectSchema.parse(VARIABLES.COMPOSE_PROJECT_NAME.default)
  );

  const use = readUse(
    [
      ...(env.PACCA_USE ?? "")
        .split(/\s+/u)
        .filter((pair) => pair !== "")
        .map(
          (value) => ({ from: "variable", name: "PACCA_USE", value }) as const
        ),
      ...flags.use.map(
        (value) => ({ from: "flag", name: "--use", value }) as const
      ),
    ],
    named
  );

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
