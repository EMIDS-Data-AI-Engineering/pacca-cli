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

const PLANE_SEED = fileURLToPath(
  new URL("../fixture/seeds/pacca-control-plane", import.meta.url)
);

export const composeFileOf = ({ cwd }: Sandbox) =>
  path.join(cwd, "pacca-control-plane", "dev", "docker-compose.yml");

export const makeStack = (repos: readonly string[] = REPO_NAMES) => {
  const sandbox = makeWorkspaceSandbox();

  makeCheckouts(sandbox.cwd, repos);
  cpSync(PLANE_SEED, path.dirname(composeFileOf(sandbox)), { recursive: true });

  return sandbox;
};

export const startStack = (sandbox: Sandbox, env: Env = {}) => {
  spawnSync(
    path.join(FIXTURE_BIN, "docker"),
    [
      "compose",
      "-p",
      "pacca-control-plane",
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
