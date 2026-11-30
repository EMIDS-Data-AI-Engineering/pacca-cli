import { existsSync, readlinkSync } from "node:fs";
import path from "node:path";

import { GIT_VERSION, makeWorkspaceSandbox } from "./helpers.ts";
import { REPO_NAMES } from "./repos.ts";
import type { TestRepo } from "./repos.ts";
import { makeRepos } from "./workspaces.ts";

export const CORTEX_API = "pacca-cortex-api";
export const CORTEX_UI = "pacca-cortex-ui";

export const AGAIN = "then run `pacca sync` again";

/** What sync writes on stderr before its first repository, unless quiet. */
export const headerOf = (
  shown: string,
  { branch = "dev", fallback = "main" } = {}
) =>
  [
    "==> [1/2] Checking prerequisites",
    `✓ git ${GIT_VERSION}`,
    `==> [2/2] Syncing repositories into ${shown} (branch: ${branch}, fallback: ${fallback})`,
    "",
  ].join("\n");

export const lines = (...texts: readonly string[]) =>
  texts.map((line) => `${line}\n`).join("");

/** The note after a new worktree whose files declare packages. */
export const packagesNoteOf = (repo: TestRepo) =>
  `! ${repo}  \`pacca install ${repo}\` installs the packages the new worktree declares\n`;

/** What a repository's link holds, or null when it has none. */
export const linkOf = (workspace: string, repo: TestRepo) => {
  const link = path.join(workspace, ".pacca", "checkouts", repo);

  return existsSync(link) ? readlinkSync(link) : null;
};

/** git's subcommand in a call's arguments, after any `-C <dir>`. */
export const subcommandOf = (args: readonly string[]) => {
  const rest = args[0] === "-C" ? args.slice(2) : args;

  return rest[0] ?? "";
};

/** The repositories a git call worked in, by the paths it was given. */
export const reposIn = (args: readonly string[], workspace: string) =>
  REPO_NAMES.filter((repo) => {
    const dir = path.join(workspace, repo);

    return args.some((arg) => arg === dir || arg.startsWith(`${dir}/`));
  });

/** A workspace holding a plain clone of each repository, on its branch. */
export const clonesOf = (...wanted: readonly [TestRepo, string][]) => {
  const sandbox = makeWorkspaceSandbox();
  const repos = makeRepos(sandbox);

  const dirs = wanted.map(([repo, branch]) => repos.clone(repo, branch));

  return { dirs, repos, sandbox };
};

export const branchIn = (repos: ReturnType<typeof makeRepos>, dir: string) =>
  repos.git(dir, ["branch", "--show-current"]).trim();

export const originSha = (
  repos: ReturnType<typeof makeRepos>,
  dir: string,
  branch: string
) => repos.git(dir, ["rev-parse", "--short", `origin/${branch}`]).trim();
