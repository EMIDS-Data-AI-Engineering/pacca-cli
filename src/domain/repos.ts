import { closest } from "../utils/closest.ts";
import type { Problem } from "./problems.ts";

const PREFIX = "pacca-";

export const REPOS = [
  "pacca-control-plane",
  "pacca-infrastructure",
  "pacca-cortex-api",
  "pacca-cortex-ui",
  "pacca-synapse-api",
  "pacca-synapse-ui",
  "pacca-connector-work-items",
  "pacca-connector-code",
  "pacca-connector-notifications",
  "pacca-connector-inference",
  "pacca-requirements",
  "pacca-container-orchestrator",
  "pacca-agent-runner",
] as const satisfies readonly `${typeof PREFIX}${string}`[];

export type RepoName = (typeof REPOS)[number];

export const shortName = (name: RepoName) => name.slice(PREFIX.length);

export const findRepo = (typed: string) =>
  REPOS.find((name) => name === typed || shortName(name) === typed) ?? null;

const FORMS = REPOS.flatMap((name) => [name, shortName(name)]);

export const closestRepo = (typed: string) => closest(typed, FORMS);

export const unknownRepo = (typed: string) =>
  ({
    closest: closestRepo(typed),
    code: "PACCA_UNKNOWN_REPO",
    name: typed,
  }) satisfies Problem;

export const parseRepoNames = (typed: readonly string[]) => {
  const found = new Set(typed.map(findRepo));

  return {
    names: REPOS.filter((name) => found.has(name)),
    problems: typed.flatMap((name) =>
      findRepo(name) === null ? [unknownRepo(name)] : []
    ),
  };
};

export const variableOf = (repo: RepoName) =>
  `${repo.toUpperCase().replaceAll("-", "_")}_DIR`;

const CHECKOUT_VARIABLE = /^PACCA_[A-Z0-9_]+_DIR$/u;

export const isCheckoutVariable = (name: string) =>
  CHECKOUT_VARIABLE.test(name);

/**
 * The repository a checkout variable names, read back from `PACCA_<X>_DIR`
 * as `pacca-<x>`, whether or not the table has it.
 */
export const repoOfVariable = (variable: string) =>
  variable.slice(0, -"_DIR".length).toLowerCase().replaceAll("_", "-");

export const checkoutVariables = (
  links: readonly {
    readonly checkout: string | null;
    readonly repo: RepoName;
  }[]
) =>
  Object.fromEntries(
    links.flatMap(({ checkout, repo }) =>
      checkout === null ? [] : [[variableOf(repo), checkout] as const]
    )
  );
