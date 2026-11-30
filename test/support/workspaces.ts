import {
  lstatSync,
  readdirSync,
  readlinkSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import path from "node:path";

import { inject } from "vite-plus/test";

import { gitIn, remoteOf } from "../fixture/build.ts";
import type { Sandbox } from "./helpers.ts";
import { REAL_GIT } from "./programs.ts";
import type { TestRepo } from "./repos.ts";

const remote = (repo: TestRepo) => remoteOf(inject("fixture"), repo);

export const makeRepos = ({ cwd, home }: Sandbox) => {
  const git = gitIn(home, {
    file: REAL_GIT,
    searchPath: process.env.PATH ?? "",
  });

  const commit = (dir: string, file: string) => {
    writeFileSync(path.join(dir, file), `${file}\n`);
    git(dir, ["add", "--all"]);
    git(dir, ["commit", "--quiet", "--message", `add ${file}`]);
  };

  return {
    commit,
    git,
    bare: (repo: TestRepo, branches: readonly string[]) => {
      const dir = path.join(cwd, repo);

      git(cwd, ["clone", "--quiet", "--bare", remote(repo), `${dir}/.bare`]);
      writeFileSync(path.join(dir, ".git"), "gitdir: ./.bare\n");
      git(dir, [
        "config",
        "remote.origin.fetch",
        "+refs/heads/*:refs/remotes/origin/*",
      ]);
      git(dir, ["fetch", "--quiet", "origin"]);

      for (const branch of branches) {
        const worktree = path.join(dir, branch.replaceAll("/", "_"));

        git(dir, ["worktree", "add", "--quiet", worktree, branch]);
        git(worktree, [
          "branch",
          "--quiet",
          `--set-upstream-to=origin/${branch}`,
        ]);
      }

      return dir;
    },
    clone: (repo: TestRepo, branch: string) => {
      const dir = path.join(cwd, repo);

      git(cwd, ["clone", "--quiet", "--branch", branch, remote(repo), dir]);

      return dir;
    },
    fallBehind: (dir: string) => {
      const upstream = git(dir, [
        "rev-parse",
        "--symbolic-full-name",
        "@{upstream}",
      ]).trim();

      commit(dir, "LATER");
      git(dir, ["update-ref", upstream, "HEAD"]);
      git(dir, ["reset", "--quiet", "--hard", "HEAD~1"]);
    },
    link: (repo: TestRepo, target: string) => {
      symlinkSync(target, path.join(cwd, ".pacca", "checkouts", repo));
    },
    shaOf: (dir: string) => git(dir, ["rev-parse", "--short", "HEAD"]).trim(),
  };
};

const entriesOf = (root: string, dir = "") => {
  const names: readonly string[] = readdirSync(path.join(root, dir), {
    withFileTypes: true,
  }).flatMap((entry) => {
    const name = path.join(dir, entry.name);

    return entry.isDirectory() ? [name, ...entriesOf(root, name)] : [name];
  });

  return names;
};

export const snapshotOf = (root: string) =>
  new Map(
    entriesOf(root).map((name) => {
      const file = path.join(root, name);
      const stats = lstatSync(file, { bigint: true });

      return [
        name,
        {
          mtime: stats.mtimeNs,
          size: stats.size,
          target: stats.isSymbolicLink() ? readlinkSync(file) : null,
        },
      ] as const;
    })
  );
