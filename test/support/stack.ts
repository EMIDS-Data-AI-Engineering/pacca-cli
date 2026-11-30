import { spawnSync } from "node:child_process";
import { cpSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import {
  makeCheckouts,
  makeWorkspaceSandbox,
  processOptions,
} from "./helpers.ts";
import type { Env, Sandbox } from "./helpers.ts";
import { FIXTURE_BIN } from "./programs.ts";
import { REPO_NAMES } from "./repos.ts";
import { makeRepos } from "./workspaces.ts";

const SEEDS = fileURLToPath(new URL("../fixture/seeds", import.meta.url));

const PLANE = "pacca-control-plane";

const checkoutOf = ({ cwd }: Sandbox, repo: string) =>
  path.join(cwd, repo, "dev");

export const composeFileOf = (sandbox: Sandbox) =>
  path.join(checkoutOf(sandbox, PLANE), "docker-compose.yml");

/**
 * Copies a seed into a checkout: a repository's own, or one of its branch
 * overlays, such as `pacca-control-plane@extra`, laid over it.
 */
export const seedInto = (seed: string, checkout: string) => {
  cpSync(path.join(SEEDS, seed), checkout, { recursive: true });
};

export const makeStack = (repos: readonly string[] = REPO_NAMES) => {
  const sandbox = makeWorkspaceSandbox();

  makeCheckouts(sandbox.cwd, repos);
  seedInto(PLANE, checkoutOf(sandbox, PLANE));

  return sandbox;
};

/** A stack whose cortex-api and synapse-api checkouts hold their migrations. */
export const makeMigratingStack = () => {
  const sandbox = makeStack();

  for (const repo of ["pacca-cortex-api", "pacca-synapse-api"]) {
    seedInto(repo, checkoutOf(sandbox, repo));
  }

  return sandbox;
};

/**
 * A workspace as `sync` leaves it: each repository a bare clone of its test
 * remote, which holds the seeds, with its link at a `dev` worktree, and a
 * worktree for each branch `more` gives it.
 */
export const makeSyncedStack = (
  more: Partial<Record<(typeof REPO_NAMES)[number], readonly string[]>> = {}
) => {
  const sandbox = makeWorkspaceSandbox();
  const repos = makeRepos(sandbox);

  for (const repo of REPO_NAMES) {
    repos.bare(repo, ["dev", ...(more[repo] ?? [])]);
    repos.link(repo, path.join("..", "..", repo, "dev"));
  }

  return sandbox;
};

export const startStack = (sandbox: Sandbox, env: Env = {}) => {
  spawnSync(
    path.join(FIXTURE_BIN, "docker"),
    [
      "compose",
      "-p",
      PLANE,
      "-f",
      composeFileOf(sandbox),
      "up",
      "-d",
      "--wait",
    ],
    {
      ...processOptions({
        sandbox,
        env: { ...env, PACCA_TEST_DOCKER_LOG: null },
      }),
      stdio: "ignore",
    }
  );
};
