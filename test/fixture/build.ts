import { execFileSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { REPO_NAMES } from "../support/repos.ts";
import type { TestRepo } from "../support/repos.ts";

export const TEST_ORG = "TestOrg";

const SEEDS = fileURLToPath(new URL("seeds", import.meta.url));

const WITHOUT_LOCAL: ReadonlySet<TestRepo> = new Set([
  "pacca-container-orchestrator",
  "pacca-agent-runner",
]);

const MORE_BRANCHES: Readonly<Partial<Record<TestRepo, readonly string[]>>> = {
  "pacca-control-plane": ["extra", "legacy"],
  "pacca-cortex-api": ["feature/x"],
};

export const branchesOf = (repo: TestRepo) => [
  "dev",
  ...(WITHOUT_LOCAL.has(repo) ? [] : ["local"]),
  ...(MORE_BRANCHES[repo] ?? []),
];

const FIXED_DATE = "2026-01-01T00:00:00Z";

interface Git {
  readonly file: string;
  readonly searchPath: string;
}

export const gitIn =
  (root: string, { file, searchPath }: Git) =>
  (cwd: string, args: readonly string[]) =>
    execFileSync(file, args, {
      cwd,
      encoding: "utf-8",
      env: {
        GIT_AUTHOR_DATE: FIXED_DATE,
        GIT_AUTHOR_EMAIL: "fixture@pacca.invalid",
        GIT_AUTHOR_NAME: "pacca fixture",
        GIT_COMMITTER_DATE: FIXED_DATE,
        GIT_COMMITTER_EMAIL: "fixture@pacca.invalid",
        GIT_COMMITTER_NAME: "pacca fixture",
        GIT_CONFIG_GLOBAL: "/dev/null",
        GIT_CONFIG_NOSYSTEM: "1",
        HOME: root,
        PATH: searchPath,
      },
      stdio: ["ignore", "pipe", "pipe"],
    });

export const remoteOf = (root: string, repo: TestRepo) =>
  path.join(root, "remotes", TEST_ORG, `${repo}.git`);

export const buildFixture = (root: string, realGit: Git) => {
  const git = gitIn(root, realGit);

  for (const repo of REPO_NAMES) {
    const seed = path.join(root, "seeds", repo);
    const [dev, ...others] = branchesOf(repo);

    mkdirSync(seed, { recursive: true });
    git(seed, ["init", "--quiet", `--initial-branch=${dev}`]);
    writeFileSync(path.join(seed, "README.md"), `# ${repo}\n`);

    if (existsSync(path.join(SEEDS, repo))) {
      cpSync(path.join(SEEDS, repo), seed, { recursive: true });
    }

    git(seed, ["add", "--all"]);
    git(seed, ["commit", "--quiet", "--message", `${repo} on dev`]);

    for (const branch of others) {
      const overlay = path.join(
        SEEDS,
        `${repo}@${branch.replaceAll("/", "_")}`
      );

      git(seed, ["switch", "--quiet", "--create", branch, "dev"]);
      writeFileSync(path.join(seed, "BRANCH"), `${branch}\n`);

      if (existsSync(overlay)) {
        cpSync(overlay, seed, { recursive: true });
      }

      git(seed, ["add", "--all"]);
      git(seed, ["commit", "--quiet", "--message", `${repo} on ${branch}`]);
    }

    git(root, ["clone", "--quiet", "--bare", seed, remoteOf(root, repo)]);
  }
};
