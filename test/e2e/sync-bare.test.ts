import { rmSync, writeFileSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vite-plus/test";

import {
  makeWorkspaceSandbox,
  pacca,
  problemText,
} from "../support/helpers.ts";
import {
  AGAIN,
  CORTEX_API,
  CORTEX_UI,
  headerOf,
  lines,
  linkOf,
  packagesNoteOf,
} from "../support/sync.ts";
import { makeRepos } from "../support/workspaces.ts";

const AGENT_RUNNER = "pacca-agent-runner";
const REQUIREMENTS = "pacca-requirements";

describe("pacca sync in a bare layout", () => {
  it("links the worktree on the target branch, beside a plain clone", () => {
    const sandbox = makeWorkspaceSandbox();
    const repos = makeRepos(sandbox);

    repos.bare(CORTEX_API, ["dev", "local"]);
    repos.clone(CORTEX_UI, "dev");

    const { status } = pacca(["sync", "cortex-api", "cortex-ui"], { sandbox });

    expect({
      status,
      links: [linkOf(sandbox.cwd, CORTEX_API), linkOf(sandbox.cwd, CORTEX_UI)],
    }).toStrictEqual({
      links: [`../../${CORTEX_API}/dev`, `../../${CORTEX_UI}`],
      status: 0,
    });
  });

  it("adds a worktree for PACCA_BRANCH where origin has it, and falls back where it does not", () => {
    const sandbox = makeWorkspaceSandbox();
    const repos = makeRepos(sandbox);
    const api = repos.bare(CORTEX_API, ["dev"]);
    const runner = repos.bare(AGENT_RUNNER, ["dev"]);

    const run = pacca(["sync", "cortex-api", "agent-runner"], {
      sandbox,
      env: { PACCA_BRANCH: "local", PACCA_FALLBACK_BRANCH: "dev" },
    });

    expect({
      ...run,
      links: [
        linkOf(sandbox.cwd, CORTEX_API),
        linkOf(sandbox.cwd, AGENT_RUNNER),
      ],
    }).toStrictEqual({
      links: [`../../${CORTEX_API}/local`, `../../${AGENT_RUNNER}/dev`],
      status: 0,
      stderr: `${headerOf(".", { branch: "local", fallback: "dev" })}✓ pacca-cortex-api  added a worktree for local at pacca-cortex-api/local\n${packagesNoteOf(CORTEX_API)}`,
      stdout: lines(
        `✓ pacca-cortex-api    local  ${repos.shaOf(path.join(api, "local"))}`,
        `✓ pacca-agent-runner  dev    ${repos.shaOf(path.join(runner, "dev"))}  no 'local' branch`
      ),
    });
  });

  it("notes `pacca install` after a new worktree only where its files declare packages", () => {
    const sandbox = makeWorkspaceSandbox();
    const repos = makeRepos(sandbox);

    repos.bare(CORTEX_API, ["dev"]);
    repos.bare(CORTEX_UI, ["dev"]);
    repos.bare(REQUIREMENTS, ["dev"]);

    const { status, stderr } = pacca(
      ["sync", "cortex-api", "cortex-ui", "requirements"],
      { sandbox, env: { PACCA_BRANCH: "local", PACCA_FALLBACK_BRANCH: "dev" } }
    );

    expect({ status, stderr }).toStrictEqual({
      status: 0,
      stderr: [
        headerOf(".", { branch: "local", fallback: "dev" }),
        `✓ ${CORTEX_API}  added a worktree for local at ${CORTEX_API}/local\n`,
        packagesNoteOf(CORTEX_API),
        `✓ ${CORTEX_UI}  added a worktree for local at ${CORTEX_UI}/local\n`,
        packagesNoteOf(CORTEX_UI),
        `✓ ${REQUIREMENTS}  added a worktree for local at ${REQUIREMENTS}/local\n`,
      ].join(""),
    });
  });

  it("ignores a PACCA_BRANCH that exists only locally", () => {
    const sandbox = makeWorkspaceSandbox();
    const repos = makeRepos(sandbox);
    const dir = repos.bare(CORTEX_API, ["dev"]);

    repos.git(dir, [
      "worktree",
      "add",
      "--quiet",
      "-b",
      "mine",
      path.join(dir, "mine"),
      "dev",
    ]);

    const { status, stdout } = pacca(["sync", "cortex-api"], {
      sandbox,
      env: { PACCA_BRANCH: "mine", PACCA_FALLBACK_BRANCH: "dev" },
    });

    expect({
      status,
      stdout,
      link: linkOf(sandbox.cwd, CORTEX_API),
    }).toStrictEqual({
      link: `../../${CORTEX_API}/dev`,
      status: 0,
      stdout: lines(
        `✓ pacca-cortex-api  dev  ${repos.shaOf(path.join(dir, "dev"))}  no 'mine' branch`
      ),
    });
  });

  it("reports a dirty worktree on the target branch as on it", () => {
    const sandbox = makeWorkspaceSandbox();
    const repos = makeRepos(sandbox);
    const dir = repos.bare(CORTEX_API, ["dev"]);

    writeFileSync(path.join(dir, "dev", "README.md"), "changed\n");

    const { status, stdout } = pacca(["sync", "cortex-api"], { sandbox });

    expect({
      status,
      stdout,
      link: linkOf(sandbox.cwd, CORTEX_API),
    }).toStrictEqual({
      link: `../../${CORTEX_API}/dev`,
      status: 0,
      stdout: lines(
        `! pacca-cortex-api  dev  ${repos.shaOf(path.join(dir, "dev"))}  uncommitted changes`,
        "",
        "pacca-cortex-api: has uncommitted changes, on 'dev' but not fast-forwarded"
      ),
    });
  });

  it("names a registered worktree whose directory was deleted, with the fix", () => {
    const sandbox = makeWorkspaceSandbox();
    const dir = makeRepos(sandbox).bare(CORTEX_API, ["dev"]);

    rmSync(path.join(dir, "dev"), { force: true, recursive: true });

    expect(pacca(["sync", "cortex-api"], { sandbox })).toStrictEqual({
      status: 1,
      stderr: `${headerOf(".")}${problemText(
        "PACCA_NO_CHECKOUT",
        `pacca-cortex-api's worktree for 'dev' at '${path.join(dir, "dev")}' is registered with git, but its directory is gone`,
        `run \`git -C ${dir} worktree prune\`, ${AGAIN}`
      )}`,
      stdout: "",
    });
  });

  it("names a locked worktree whose directory was deleted, which git does not call prunable", () => {
    const sandbox = makeWorkspaceSandbox();
    const repos = makeRepos(sandbox);
    const dir = repos.bare(CORTEX_API, ["dev"]);
    const worktree = path.join(dir, "dev");

    repos.git(dir, ["worktree", "lock", worktree]);
    rmSync(worktree, { force: true, recursive: true });

    expect(pacca(["--quiet", "sync", "cortex-api"], { sandbox })).toStrictEqual(
      {
        status: 1,
        stderr: problemText(
          "PACCA_NO_CHECKOUT",
          `pacca-cortex-api's worktree for 'dev' at '${worktree}' is registered with git and locked, but its directory is gone`,
          `mount the drive or network share that holds '${worktree}', or, if it is gone for good, run \`git -C ${dir} worktree unlock ${worktree}\` and \`git -C ${dir} worktree prune\`, ${AGAIN}`
        ),
        stdout: "",
      }
    );
  });
});
