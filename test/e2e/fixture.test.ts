import { spawn, spawnSync } from "node:child_process";
import { once } from "node:events";
import { mkdirSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vite-plus/test";

import { gitCalls } from "../support/calls.ts";
import { makeSandbox, processOptions } from "../support/helpers.ts";
import type { Env, Sandbox } from "../support/helpers.ts";
import { FIXTURE_BIN } from "../support/programs.ts";
import { REPO_NAMES } from "../support/repos.ts";

const STUB = path.join(FIXTURE_BIN, "git");

const urlOf = (repo: string) => `https://github.com/TestOrg/${repo}.git`;

const UNREACHABLE =
  "fatal: unable to access 'https://github.com/': Could not resolve host: github.com\n";

const git = (
  args: readonly string[],
  env: Env = {},
  sandbox: Sandbox = makeSandbox()
) => {
  const { status, stderr, stdout } = spawnSync(STUB, args, {
    ...processOptions({ env, sandbox }),
    encoding: "utf-8",
  });

  return { status, stderr, stdout };
};

const branchesOf = (repo: string) =>
  git(["ls-remote", "--heads", urlOf(repo)])
    .stdout.split("\n")
    .filter((line) => line !== "")
    .map((line) => line.replace(/^\S+\trefs\/heads\//u, ""));

const statusOf = async (sandbox: Sandbox, env: Env) => {
  const child = spawn(STUB, ["ls-remote", urlOf("pacca-cortex-api")], {
    ...processOptions({ env, sandbox }),
    stdio: "ignore",
  });

  await once(child, "close");

  return child.exitCode;
};

describe("the e2e fixture", () => {
  it("gives every repository a remote with dev, reached through its GitHub URL", () => {
    expect(
      REPO_NAMES.filter((repo) => !branchesOf(repo).includes("dev"))
    ).toStrictEqual([]);
  });

  it("gives all but two repositories a local branch", () => {
    expect(
      REPO_NAMES.filter((repo) => !branchesOf(repo).includes("local"))
    ).toHaveLength(2);
  });

  it.each([
    { branches: ["extra", "legacy"], repo: "pacca-control-plane" },
    { branches: ["feature/x"], repo: "pacca-cortex-api" },
  ])("gives $repo the branches $branches", ({ branches, repo }) => {
    expect(branchesOf(repo)).toStrictEqual(expect.arrayContaining(branches));
  });
});

describe("the git stub", () => {
  it("fails the named subcommand as git does when it cannot reach the remote, after git's own options", () => {
    const sandbox = makeSandbox();

    expect(
      git(["-C", sandbox.cwd, "ls-remote", urlOf("pacca-cortex-api")], {
        PACCA_TEST_GIT_FAIL: "ls-remote",
      })
    ).toStrictEqual({ status: 128, stderr: UNREACHABLE, stdout: "" });
  });

  it("passes every other subcommand to the real git", () => {
    expect(
      git(["ls-remote", urlOf("pacca-cortex-api")], {
        PACCA_TEST_GIT_FAIL: "fetch",
      }).status
    ).toBe(0);
  });

  it.each([
    { fail: "fetch ls-remote", status: 128 },
    { fail: "fetch ls", status: 0 },
  ])(
    "fails each of several subcommands separated by spaces, and only a whole one: $fail",
    ({ fail, status }) => {
      expect(
        git(["ls-remote", urlOf("pacca-cortex-api")], {
          PACCA_TEST_GIT_FAIL: fail,
        }).status
      ).toBe(status);
    }
  );

  it("fails only the calls whose arguments hold the text it is given", () => {
    const env = {
      PACCA_TEST_GIT_FAIL: "ls-remote",
      PACCA_TEST_GIT_FAIL_MATCH: "pacca-cortex-api",
    };

    expect(
      ["pacca-cortex-api", "pacca-synapse-api"].map(
        (repo) => git(["ls-remote", urlOf(repo)], env).status
      )
    ).toStrictEqual([128, 0]);
  });

  it("fails only the first calls it is told to, even when they run at once", async () => {
    const sandbox = makeSandbox();
    const counts = path.join(sandbox.root, "counts");

    mkdirSync(counts);

    const env = {
      PACCA_TEST_GIT_COUNTS: counts,
      PACCA_TEST_GIT_FAIL: "ls-remote",
      PACCA_TEST_GIT_FAIL_TIMES: "2",
    };

    const statuses = await Promise.all(
      Array.from({ length: 6 }, async () => await statusOf(sandbox, env))
    );

    expect({
      failed: statuses.filter((status) => status === 128).length,
      passed: statuses.filter((status) => status === 0).length,
    }).toStrictEqual({ failed: 2, passed: 4 });
  });

  it("prints the message it is given in place of git's", () => {
    expect(
      git(["ls-remote", urlOf("pacca-cortex-api")], {
        PACCA_TEST_GIT_FAIL: "ls-remote",
        PACCA_TEST_GIT_MESSAGE: "fatal: repository not found",
      }).stderr
    ).toBe("fatal: repository not found\n");
  });

  it("logs every call, a failed one and --version included, with its directory and arguments", async () => {
    const sandbox = makeSandbox();
    const env = { PACCA_TEST_GIT_FAIL: "ls-remote" };

    git(["--version"], env, sandbox);
    git(
      ["-C", sandbox.home, "ls-remote", urlOf("pacca-cortex-api")],
      env,
      sandbox
    );
    await Promise.all(
      Array.from({ length: 4 }, async () => await statusOf(sandbox, {}))
    );

    expect(gitCalls(sandbox)).toStrictEqual([
      { args: ["--version"], cwd: sandbox.cwd, env: {} },
      {
        args: ["-C", sandbox.home, "ls-remote", urlOf("pacca-cortex-api")],
        cwd: sandbox.cwd,
        env: {},
      },
      ...Array.from({ length: 4 }, () => ({
        args: ["ls-remote", urlOf("pacca-cortex-api")],
        cwd: sandbox.cwd,
        env: {},
      })),
    ]);
  });

  it("refuses to count without a directory to count in", () => {
    expect(
      git(["ls-remote", urlOf("pacca-cortex-api")], {
        PACCA_TEST_GIT_FAIL: "ls-remote",
        PACCA_TEST_GIT_FAIL_TIMES: "1",
      })
    ).toStrictEqual({
      status: 2,
      stderr:
        "PACCA_TEST_GIT_FAIL_TIMES needs PACCA_TEST_GIT_COUNTS to be a directory\n",
      stdout: "",
    });
  });
});
