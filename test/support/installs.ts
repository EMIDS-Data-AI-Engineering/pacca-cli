import { existsSync, readFileSync } from "node:fs";
import path from "node:path";

import { installCalls } from "./calls.ts";
import { makeWorkspaceSandbox } from "./helpers.ts";
import type { Sandbox } from "./helpers.ts";
import { REPO_NAMES } from "./repos.ts";
import type { TestRepo } from "./repos.ts";
import { makeRepos } from "./workspaces.ts";

export const STAMP = ".pacca-install";

/**
 * A workspace holding a plain clone of each repository on dev, each linked,
 * so that `install` finds the seeds' files.
 */
export const installWorkspace = (repos: readonly TestRepo[] = REPO_NAMES) => {
  const sandbox = makeWorkspaceSandbox();
  const made = makeRepos(sandbox);

  const checkouts = new Map(
    repos.map((repo) => {
      const dir = made.clone(repo, "dev");

      made.link(repo, dir);

      return [repo, dir] as const;
    })
  );

  return { checkouts, sandbox, git: made.git };
};

/**
 * Each tool call as `<repo>: <tool> <args>`, with the checkout written
 * `<checkout>`, and `(cwd)` for a call made in pacca's own directory.
 */
export const toolCalls = (
  sandbox: Sandbox,
  checkouts: ReadonlyMap<TestRepo, string>
) =>
  installCalls(sandbox)
    .map(({ args, cwd, tool }) => {
      const found = [...checkouts].find(([, dir]) => dir === cwd);

      const shown =
        found === undefined
          ? args
          : args.map((arg) => arg.replaceAll(found[1], "<checkout>"));

      const where = cwd === sandbox.cwd ? "(cwd)" : cwd;

      return `${found?.[0] ?? where}: ${[tool, ...shown].join(" ")}`;
    })
    .toSorted();

/** What the stamp in a checkout's output directory holds, or null. */
export const stampIn = (checkout: string, dir: "node_modules" | ".venv") => {
  const file = path.join(checkout, dir, STAMP);

  if (!existsSync(file)) {
    return null;
  }

  const stamp: unknown = JSON.parse(readFileSync(file, "utf-8"));

  return stamp;
};

/** Each row with its time written `<time>`. */
export const timeless = (text: string) =>
  text.replaceAll(/ {2}(?:\d+\.\d|\d+|\d+m \d+)s(?=[;\n])/gu, "  <time>");
