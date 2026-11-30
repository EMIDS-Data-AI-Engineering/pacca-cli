import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdirSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import path from "node:path";
import { text } from "node:stream/consumers";
import { stripVTControlCharacters } from "node:util";

import { describe, expect, it } from "vite-plus/test";

import {
  binWith,
  MAIN,
  makeCheckouts,
  makeWorkspaceSandbox,
  pacca,
  processOptions,
  problemText,
  writeConfig,
} from "../support/helpers.ts";
import type { Sandbox } from "../support/helpers.ts";
import { REPO_NAMES } from "../support/repos.ts";
import type { TestRepo } from "../support/repos.ts";
import { paccaAtTerminal } from "../support/terminal.ts";
import { makeRepos, snapshotOf } from "../support/workspaces.ts";

const rowsOf =
  (widths: readonly number[]) =>
  (...cells: readonly string[]) =>
    cells
      .map((cell, index) => cell.padEnd(widths[index] ?? 0))
      .join("  ")
      .trimEnd();

const lines = (...texts: readonly string[]) =>
  texts.map((line) => `${line}\n`).join("");

const unlinked = (repo: TestRepo) => ({
  repo,
  layout: null,
  link: null,
  others: [],
  running: null,
});

const MISSING_AFTER_SYNAPSE_API = REPO_NAMES.slice(5);

const busyWorkspace = () => {
  const sandbox = makeWorkspaceSandbox();
  const repos = makeRepos(sandbox);

  const controlPlane = repos.bare("pacca-control-plane", [
    "dev",
    "extra",
    "local",
  ]);

  rmSync(path.join(controlPlane, "extra"), { recursive: true });
  repos.fallBehind(path.join(controlPlane, "dev"));
  repos.link("pacca-control-plane", "../../pacca-control-plane/dev");

  const cortexApi = repos.bare("pacca-cortex-api", ["dev", "local"]);

  repos.commit(path.join(cortexApi, "local"), "AHEAD");
  writeFileSync(path.join(cortexApi, "local", "NOTES.md"), "notes\n");
  repos.link("pacca-cortex-api", "../../pacca-cortex-api/local");

  const cortexUi = repos.clone("pacca-cortex-ui", "dev");
  const cortexUiLocal = path.join(sandbox.cwd, "pacca-cortex-ui-local");

  repos.git(cortexUi, ["worktree", "add", "--quiet", cortexUiLocal, "local"]);
  repos.link("pacca-cortex-ui", "../../pacca-cortex-ui");

  repos.link("pacca-synapse-api", "../../pacca-synapse-api/dev");

  return {
    sandbox,
    sha: {
      controlPlane: repos.shaOf(path.join(controlPlane, "dev")),
      controlPlaneLocal: repos.shaOf(path.join(controlPlane, "local")),
      cortexApi: repos.shaOf(path.join(cortexApi, "local")),
      cortexApiDev: repos.shaOf(path.join(cortexApi, "dev")),
      cortexUi: repos.shaOf(cortexUi),
      cortexUiLocal: repos.shaOf(cortexUiLocal),
    },
  };
};

type Shas = ReturnType<typeof busyWorkspace>["sha"];

const checkout = (
  dir: string,
  branch: string,
  sha: string,
  { ahead = 0, behind = 0, state = "clean" } = {}
) => ({ ahead, behind, branch, dir, sha, state });

const busyView = (sha: Shas) => {
  const row = rowsOf([29, 7, 7, 5, 2]);

  return [
    lines(
      row("pacca-control-plane", "dev", sha.controlPlane, "clean", "↓1"),
      row("  ○", "extra", "", "gone"),
      row("  ○", "local", sha.controlPlaneLocal, "clean"),
      row("pacca-infrastructure", "missing"),
      row("pacca-cortex-api", "local", sha.cortexApi, "dirty", "↑1"),
      row("  ○", "dev", sha.cortexApiDev, "clean"),
      row("pacca-cortex-ui", "dev", sha.cortexUi, "clean"),
      row(
        "  ○",
        "local",
        sha.cortexUiLocal,
        "clean",
        "",
        "in ../pacca-cortex-ui-local/"
      ),
      row(
        "pacca-synapse-api",
        "missing",
        "",
        "",
        "",
        "→ ../../pacca-synapse-api/dev"
      ),
      ...MISSING_AFTER_SYNAPSE_API.map((repo) => row(repo, "missing"))
    ),
    lines(
      "13 repositories: 2 clean, 1 dirty, and 10 missing. 1 runs a branch other than 'dev'.",
      "3 have worktrees the stack is not running (○).",
      "pacca-control-plane is 1 commit behind origin (as of the last fetch)."
    ),
    lines(
      "  local has a worktree in pacca-control-plane and pacca-cortex-api,",
      "  but the stack runs it only in pacca-cortex-api. To run it in both:",
      "    pacca link pacca-control-plane local",
      "    pacca up"
    ),
  ].join("\n");
};

const halfRunningWorkspace = (sandbox: Sandbox) => {
  const repos = makeRepos(sandbox);

  repos.bare("pacca-control-plane", ["dev", "local"]);
  repos.link("pacca-control-plane", "../../pacca-control-plane/dev");
  repos.bare("pacca-cortex-api", ["local"]);
  repos.link("pacca-cortex-api", "../../pacca-cortex-api/local");
};

const twoClones = () => {
  const sandbox = makeWorkspaceSandbox();
  const repos = makeRepos(sandbox);
  const controlPlane = repos.clone("pacca-control-plane", "dev");
  const cortexApi = repos.clone("pacca-cortex-api", "dev");

  repos.link("pacca-control-plane", "../../pacca-control-plane");
  repos.link("pacca-cortex-api", "../../pacca-cortex-api");

  return {
    cortexApi,
    repos,
    sandbox,
    sha: {
      controlPlane: repos.shaOf(controlPlane),
      cortexApi: repos.shaOf(cortexApi),
    },
  };
};

const GIT_MESSAGE = "fatal: index file corrupt";

const failingStatus = (dir: string) => ({
  PACCA_TEST_GIT_FAIL: "status",
  PACCA_TEST_GIT_FAIL_MATCH: ` ${dir} `,
  PACCA_TEST_GIT_MESSAGE: GIT_MESSAGE,
});

const gitFailed = (dir: string) => ({
  fix: "fix what git reported for pacca-cortex-api, then run `pacca status` again",
  message: `pacca-cortex-api: \`git status --porcelain=v2 --branch -z\` in '${dir}' exited with status 128: ${GIT_MESSAGE}`,
});

describe("pacca status", () => {
  it("shows the table with other worktrees, every missing repository, the summary, and the hints through a pipe, without colour", () => {
    const { sandbox, sha } = busyWorkspace();

    expect(pacca(["status"], { sandbox })).toStrictEqual({
      status: 0,
      stderr: "",
      stdout: busyView(sha),
    });
  });

  it("shows the same view at a terminal, in colour", () => {
    const { sandbox, sha } = busyWorkspace();
    const { output, status } = paccaAtTerminal(["status"], { sandbox });

    expect({ status, plain: stripVTControlCharacters(output) }).toStrictEqual({
      plain: busyView(sha),
      status: 0,
    });
    expect(
      [
        "\u001B[35mlocal\u001B[39m",
        "\u001B[33mdirty\u001B[39m",
        "\u001B[33m↓1\u001B[39m",
        "\u001B[31mmissing\u001B[39m",
        "\u001B[31mgone\u001B[39m",
        "\n\u001B[2m  ○",
        "\n  \u001B[35mlocal\u001B[39m has a worktree in",
        "\n    \u001B[1mpacca link pacca-control-plane local\u001B[22m\n",
        "\n    \u001B[1mpacca up\u001B[22m\n",
      ].filter((styled) => !output.includes(styled))
    ).toStrictEqual([]);
  });

  it("holds every field in --json, other worktrees, layouts, and hints included", () => {
    const { sandbox, sha } = busyWorkspace();

    const { status, stderr, stdout } = pacca(["--json", "status"], {
      sandbox,
    });

    const envelope: unknown = JSON.parse(stdout);

    expect({ envelope, status, stderr }).toStrictEqual({
      envelope: {
        command: "status",
        ok: true,
        result: {
          branch: "dev",
          fallback: "main",
          hints: [
            {
              branch: "local",
              checkedOut: ["pacca-control-plane", "pacca-cortex-api"],
              commands: [
                ["pacca", "link", "pacca-control-plane", "local"],
                ["pacca", "up"],
              ],
              running: ["pacca-cortex-api"],
            },
          ],
          repos: [
            {
              layout: "bare",
              link: "../../pacca-control-plane/dev",
              others: [
                { branch: "extra", dir: "extra", state: "gone" },
                checkout("local", "local", sha.controlPlaneLocal),
              ],
              repo: "pacca-control-plane",
              running: checkout("dev", "dev", sha.controlPlane, { behind: 1 }),
            },
            unlinked("pacca-infrastructure"),
            {
              layout: "bare",
              link: "../../pacca-cortex-api/local",
              others: [checkout("dev", "dev", sha.cortexApiDev)],
              repo: "pacca-cortex-api",
              running: checkout("local", "local", sha.cortexApi, {
                ahead: 1,
                state: "dirty",
              }),
            },
            {
              layout: "clone",
              link: "../../pacca-cortex-ui",
              others: [
                checkout(
                  "../pacca-cortex-ui-local",
                  "local",
                  sha.cortexUiLocal
                ),
              ],
              repo: "pacca-cortex-ui",
              running: checkout("", "dev", sha.cortexUi),
            },
            {
              layout: null,
              link: "../../pacca-synapse-api/dev",
              others: [],
              repo: "pacca-synapse-api",
              running: null,
            },
            ...MISSING_AFTER_SYNAPSE_API.map((repo) => unlinked(repo)),
          ],
          workspace: sandbox.cwd,
        },
        schemaVersion: 1,
      },
      status: 0,
      stderr: "",
    });
  });

  it("reports uncommitted work, and changes nothing in the workspace", () => {
    const sandbox = makeWorkspaceSandbox();
    const repos = makeRepos(sandbox);
    const clone = repos.clone("pacca-control-plane", "dev");
    const bare = repos.bare("pacca-cortex-api", ["dev"]);
    const worktree = path.join(bare, "dev");
    const longAgo = new Date("2001-01-01T00:00:00Z");

    repos.link("pacca-control-plane", "../../pacca-control-plane");
    repos.link("pacca-cortex-api", "../../pacca-cortex-api/dev");

    for (const dir of [clone, worktree]) {
      utimesSync(path.join(dir, "README.md"), longAgo, longAgo);
      writeFileSync(path.join(dir, "NOTES.md"), "notes\n");
    }

    const before = snapshotOf(sandbox.cwd);
    const row = rowsOf([19, 3, 7, 5]);
    const ran = pacca(["status", "control-plane", "cortex-api"], { sandbox });

    expect({ ...ran, unchanged: snapshotOf(sandbox.cwd) }).toStrictEqual({
      status: 0,
      stderr: "",
      stdout: [
        lines(
          row("pacca-control-plane", "dev", repos.shaOf(clone), "dirty"),
          row("pacca-cortex-api", "dev", repos.shaOf(worktree), "dirty")
        ),
        lines("2 repositories: 2 dirty."),
      ].join("\n"),
      unchanged: before,
    });
  });

  it.each([{ named: "pacca-cortex-api" }, { named: "cortex-api" }])(
    "shows $named alone",
    ({ named }) => {
      const { sandbox, sha } = twoClones();
      const row = rowsOf([16, 3, 7, 5]);

      expect(pacca(["status", named], { sandbox })).toStrictEqual({
        status: 0,
        stderr: "",
        stdout: [
          lines(row("pacca-cortex-api", "dev", sha.cortexApi, "clean")),
          lines("1 repository: 1 clean."),
        ].join("\n"),
      });
    }
  );

  it.each([
    {
      name: "from inside it",
      needsFlag: false,
      run: ({ cwd }: Sandbox) => ({ cwd, args: [], env: {} }),
    },
    {
      name: "from inside it, with -C naming it",
      needsFlag: false,
      run: ({ cwd }: Sandbox) => ({ cwd, args: ["-C", "."], env: {} }),
    },
    {
      name: "from outside it, with -C naming it",
      needsFlag: true,
      run: ({ cwd, root }: Sandbox) => ({
        args: ["-C", cwd],
        cwd: root,
        env: {},
      }),
    },
    {
      name: "from inside another workspace, with -C naming it",
      needsFlag: true,
      run: ({ cwd, root }: Sandbox) => {
        const other = path.join(root, "other");

        mkdirSync(path.join(other, ".pacca", "checkouts"), { recursive: true });

        return { cwd: other, args: ["-C", cwd], env: {} };
      },
    },
    {
      name: "from outside it, with PACCA_WORKSPACE naming it",
      needsFlag: true,
      run: ({ cwd, root }: Sandbox) => ({
        args: [],
        cwd: root,
        env: { PACCA_WORKSPACE: cwd },
      }),
    },
    {
      name: "from outside it, when it is the saved workspace",
      needsFlag: false,
      run: ({ configFile, cwd, root }: Sandbox) => {
        writeConfig(configFile, JSON.stringify({ workspace: cwd }));

        return { args: [], cwd: root, env: {} };
      },
    },
  ])(
    "puts -C in a hint's commands only when pacca would not find the workspace on its own: $name",
    ({ needsFlag, run }) => {
      const sandbox = makeWorkspaceSandbox();

      halfRunningWorkspace(sandbox);

      const { args, cwd, env } = run(sandbox);
      const prefix = needsFlag ? ["pacca", "-C", sandbox.cwd] : ["pacca"];

      const { stdout } = pacca(["--json", ...args, "status"], {
        cwd,
        env,
        sandbox,
      });

      const envelope: unknown = JSON.parse(stdout);

      expect(envelope).toMatchObject({
        ok: true,
        result: {
          hints: [
            {
              commands: [
                [...prefix, "link", "pacca-control-plane", "local"],
                [...prefix, "up"],
              ],
            },
          ],
        },
      });
    }
  );

  it("stops quietly with exit 141 when stdout's reader goes away", async () => {
    const { sandbox } = twoClones();

    const child = spawn(process.execPath, [MAIN, "status"], {
      ...processOptions({ sandbox }),
      stdio: ["ignore", "pipe", "pipe"],
    });

    child.stdout.destroy();

    const [stderr] = await Promise.all([
      text(child.stderr),
      once(child, "close"),
    ]);

    expect({ stderr, status: child.exitCode }).toStrictEqual({
      status: 141,
      stderr: "",
    });
  });

  it("fails on a link to a directory that is not a repository, even inside another repository", () => {
    const sandbox = makeWorkspaceSandbox();
    const dir = path.join(sandbox.cwd, "pacca-control-plane", "dev");

    makeRepos(sandbox).git(sandbox.root, ["init", "--quiet"]);
    makeCheckouts(sandbox.cwd, ["pacca-control-plane"]);

    const words =
      "fatal: not a git repository (or any of the parent directories): .git";

    expect(pacca(["status"], { sandbox })).toStrictEqual({
      status: 1,
      stderr: `${words}\n${problemText(
        "PACCA_GIT_FAILED",
        `pacca-control-plane: \`git status --porcelain=v2 --branch -z\` in '${dir}' exited with status 128: ${words}`,
        "fix what git reported for pacca-control-plane, then run `pacca status` again"
      )}`,
      stdout: "",
    });
  });

  it("exits 1 with PACCA_TOOL_MISSING, naming git, when git is not on PATH", () => {
    const sandbox = makeWorkspaceSandbox();

    makeCheckouts(sandbox.cwd, ["pacca-control-plane"]);

    expect(
      pacca(["status"], { sandbox, env: { PATH: binWith(sandbox, {}) } })
    ).toStrictEqual({
      status: 1,
      stderr: problemText(
        "PACCA_TOOL_MISSING",
        "git is not on PATH, and `pacca status` needs it",
        "install git, then run `pacca status` again"
      ),
      stdout: "",
    });
  });

  it.each([{ args: [] }, { args: ["--quiet"] }])(
    "prints the rows read before git failed, git's own words, then the error, with $args",
    ({ args }) => {
      const { cortexApi, sandbox, sha } = twoClones();
      const { fix, message } = gitFailed(cortexApi);
      const row = rowsOf([20, 7, 7, 5]);

      expect(
        pacca(["status", ...args], { sandbox, env: failingStatus(cortexApi) })
      ).toStrictEqual({
        status: 1,
        stderr: `${GIT_MESSAGE}\n${problemText("PACCA_GIT_FAILED", message, fix)}`,
        stdout: lines(
          row("pacca-control-plane", "dev", sha.controlPlane, "clean"),
          row("pacca-infrastructure", "missing")
        ),
      });
    }
  );

  it("leaves the result out of the --json envelope when git fails", () => {
    const { cortexApi, sandbox } = twoClones();

    const { stdout } = pacca(["--json", "status"], {
      sandbox,
      env: failingStatus(cortexApi),
    });

    const envelope: unknown = JSON.parse(stdout);

    expect(envelope).toStrictEqual({
      command: "status",
      errors: [{ code: "PACCA_GIT_FAILED", ...gitFailed(cortexApi) }],
      ok: false,
      schemaVersion: 1,
    });
  });
});
