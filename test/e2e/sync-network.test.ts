import { mkdirSync, readdirSync } from "node:fs";
import path from "node:path";

import { describe, expect, inject, it } from "vite-plus/test";

import { remoteOf, TEST_ORG } from "../fixture/build.ts";
import { gitCalls } from "../support/calls.ts";
import {
  makeSandbox,
  makeWorkspaceSandbox,
  pacca,
  problemText,
} from "../support/helpers.ts";
import type { TestRepo } from "../support/repos.ts";
import {
  AGAIN,
  branchIn,
  clonesOf,
  CORTEX_API,
  CORTEX_UI,
  headerOf,
  lines,
  reposIn,
  subcommandOf,
} from "../support/sync.ts";
import { makeRepos } from "../support/workspaces.ts";

const SYNAPSE_API = "pacca-synapse-api";
const SYNAPSE_UI = "pacca-synapse-ui";

const NETWORK_FIX = `check the network, and that git can reach origin with your credentials, ${AGAIN}`;

const UNREACHABLE =
  "fatal: unable to access 'https://github.com/': Could not resolve host: github.com";

const FETCH = "`git fetch -q --prune origin`";

const networkFailed = (
  repo: TestRepo,
  dir: string,
  command: string,
  ending: string,
  words: string
) =>
  problemText(
    "PACCA_GIT_NETWORK_FAILED",
    `${repo}: ${command} in '${dir}' ${ending}: ${words}`,
    NETWORK_FIX
  );

describe("pacca sync over the network", () => {
  it("calls an unreachable remote an error, and never falls back to another branch", () => {
    const { dirs, repos, sandbox } = clonesOf([CORTEX_API, "dev"]);
    const [dir = ""] = dirs;

    const run = pacca(["--quiet", "sync", "cortex-api"], {
      sandbox,
      env: {
        PACCA_FALLBACK_BRANCH: "local",
        PACCA_TEST_GIT_FAIL: "ls-remote",
        PACCA_TEST_GIT_FAIL_MATCH: "refs/heads/dev",
      },
    });

    expect({
      ...run,
      branch: branchIn(repos, dir),
      asked: gitCalls(sandbox)
        .filter(({ args }) => subcommandOf(args) === "ls-remote")
        .map(({ args }) => args.at(-1)),
    }).toStrictEqual({
      asked: ["refs/heads/dev", "refs/heads/dev", "refs/heads/dev"],
      branch: "dev",
      status: 1,
      stderr: `${UNREACHABLE}\n${networkFailed(
        CORTEX_API,
        dir,
        "`git ls-remote --exit-code --heads origin refs/heads/dev`",
        "exited with status 128 on each of 3 tries",
        UNREACHABLE
      )}`,
      stdout: "",
    });
  });

  it("notes each retry with git's words when a remote fails twice and then answers", () => {
    const { dirs, repos, sandbox } = clonesOf([CORTEX_API, "dev"]);
    const [dir = ""] = dirs;
    const counts = path.join(sandbox.root, "counts");

    mkdirSync(counts);

    const run = pacca(["sync", "cortex-api"], {
      sandbox,
      env: {
        PACCA_TEST_GIT_COUNTS: counts,
        PACCA_TEST_GIT_FAIL: "fetch",
        PACCA_TEST_GIT_FAIL_TIMES: "2",
      },
    });

    const retried = (delay: number) =>
      `! pacca-cortex-api  ${FETCH} failed, trying again in ${delay}s: ${UNREACHABLE}`;

    expect({
      ...run,
      fetches: gitCalls(sandbox).filter(
        ({ args }) => subcommandOf(args) === "fetch"
      ).length,
    }).toStrictEqual({
      fetches: 3,
      status: 0,
      stderr: `${headerOf(".")}${lines(UNREACHABLE, retried(1), UNREACHABLE, retried(2))}`,
      stdout: lines(`✓ pacca-cortex-api  dev  ${repos.shaOf(dir)}`),
    });
  });

  it("does not try a refused credential again", () => {
    const { dirs, sandbox } = clonesOf([CORTEX_API, "dev"]);
    const [dir = ""] = dirs;
    const refused = `fatal: Authentication failed for 'https://github.com/TestOrg/${CORTEX_API}.git/'`;

    const run = pacca(["--quiet", "sync", "cortex-api"], {
      sandbox,
      env: { PACCA_TEST_GIT_FAIL: "fetch", PACCA_TEST_GIT_MESSAGE: refused },
    });

    expect({
      ...run,
      fetches: gitCalls(sandbox).filter(
        ({ args }) => subcommandOf(args) === "fetch"
      ).length,
    }).toStrictEqual({
      fetches: 1,
      status: 1,
      stderr: `${refused}\n${networkFailed(CORTEX_API, dir, FETCH, "exited with status 128", refused)}`,
      stdout: "",
    });
  });

  it("tries no other repository when the first cannot reach origin, so that a credential prompt comes once", () => {
    const sandbox = makeSandbox();
    const workspace = path.join(sandbox.cwd, "ws");
    const url = `https://github.com/${TEST_ORG}/${CORTEX_API}.git`;
    const refused = `fatal: Authentication failed for '${url}/'`;

    const run = pacca(
      ["sync", "-C", "ws", "cortex-api", "cortex-ui", "synapse-api"],
      {
        sandbox,
        env: { PACCA_TEST_GIT_FAIL: "clone", PACCA_TEST_GIT_MESSAGE: refused },
      }
    );

    expect({
      ...run,
      reached: gitCalls(sandbox).flatMap(({ args }) =>
        reposIn(args, workspace)
      ),
    }).toStrictEqual({
      reached: [CORTEX_API],
      status: 1,
      stderr: `${headerOf("ws")}${lines(
        refused,
        `! did not try 2 more repositories, because ${CORTEX_API} could not reach origin`
      )}${networkFailed(
        CORTEX_API,
        workspace,
        `\`git clone -q -- ${url} ${path.join(workspace, CORTEX_API)}\``,
        "exited with status 128",
        refused
      )}`,
      stdout: "",
    });
  });

  it("still reaches origin for the rest when the first fails for a reason of its own", () => {
    const { sandbox } = clonesOf([CORTEX_UI, "dev"]);

    pacca(["--quiet", "sync", "cortex-api", "cortex-ui"], {
      sandbox,
      env: { PACCA_USE: "cortex-api=nowhere" },
    });

    expect(
      gitCalls(sandbox).flatMap(({ args }) =>
        subcommandOf(args) === "fetch" ? reposIn(args, sandbox.cwd) : []
      )
    ).toStrictEqual([CORTEX_API, CORTEX_UI]);
  });

  it("names every repository that fails, each with git's words, and touches no checkout", () => {
    const { dirs, repos, sandbox } = clonesOf(
      [CORTEX_API, "local"],
      [SYNAPSE_API, "dev"],
      [SYNAPSE_UI, "dev"]
    );

    const [api = "", synapseApi = "", synapseUi = ""] = dirs;
    const tries = "exited with status 128 on each of 3 tries";

    const run = pacca(
      ["--quiet", "sync", "cortex-api", "synapse-api", "synapse-ui"],
      {
        sandbox,
        env: {
          PACCA_TEST_GIT_FAIL: "fetch",
          PACCA_TEST_GIT_FAIL_MATCH: "synapse",
        },
      }
    );

    expect({
      ...run,
      branch: branchIn(repos, api),
      links: readdirSync(path.join(sandbox.cwd, ".pacca", "checkouts")),
    }).toStrictEqual({
      branch: "local",
      links: [],
      status: 1,
      stderr: `${lines(UNREACHABLE, UNREACHABLE)}${networkFailed(
        SYNAPSE_API,
        synapseApi,
        FETCH,
        tries,
        UNREACHABLE
      )}${networkFailed(SYNAPSE_UI, synapseUi, FETCH, tries, UNREACHABLE)}`,
      stdout: "",
    });
  });

  it("names a clone that does not fetch the target branch", () => {
    const sandbox = makeWorkspaceSandbox();
    const repos = makeRepos(sandbox);
    const dir = path.join(sandbox.cwd, CORTEX_API);

    repos.git(sandbox.cwd, [
      "clone",
      "--quiet",
      "--single-branch",
      "--branch",
      "local",
      remoteOf(inject("fixture"), CORTEX_API),
      dir,
    ]);

    expect({
      ...pacca(["sync", "cortex-api"], { sandbox }),
      branch: branchIn(repos, dir),
    }).toStrictEqual({
      branch: "local",
      status: 1,
      stderr: `${headerOf(".")}${problemText(
        "PACCA_CLONE_UNUSABLE",
        `pacca-cortex-api: origin has 'dev', but the clone at '${dir}' did not fetch it, so it may be a single-branch or shallow clone`,
        `move '${dir}' aside, ${AGAIN}, which clones it afresh`
      )}`,
      stdout: "",
    });
  });
});
