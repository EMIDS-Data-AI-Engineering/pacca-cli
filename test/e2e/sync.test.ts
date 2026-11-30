import { spawn } from "node:child_process";
import { once } from "node:events";
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import path from "node:path";
import { text } from "node:stream/consumers";

import { describe, expect, it } from "vite-plus/test";

import { TEST_ORG } from "../fixture/build.ts";
import { dockerCalls, gitCalls } from "../support/calls.ts";
import {
  MAIN,
  makeSandbox,
  pacca,
  problemText,
  processOptions,
  startPacca,
} from "../support/helpers.ts";
import { lockOf } from "../support/lock.ts";
import { napping, readState, STOPPING } from "../support/naps.ts";
import { REPO_NAMES } from "../support/repos.ts";
import {
  AGAIN,
  branchIn,
  clonesOf,
  CORTEX_API,
  CORTEX_UI,
  headerOf,
  lines,
  linkOf,
  originSha,
  reposIn,
  subcommandOf,
} from "../support/sync.ts";
import { makeRepos, snapshotOf } from "../support/workspaces.ts";

const SYNAPSE_API = "pacca-synapse-api";

const IGNORED = ".bare/\n.git\n";

const MERGE_WORDS = "fatal: Not possible to fast-forward, aborting";

const MERGE_REFUSED = `${MERGE_WORDS}.`;

const FAILING_MERGE = {
  PACCA_TEST_GIT_FAIL: "merge",
  PACCA_TEST_GIT_FAIL_MATCH: CORTEX_UI,
  PACCA_TEST_GIT_MESSAGE: MERGE_REFUSED,
};

const mergeFailed = (dir: string) => ({
  fix: "fix what git reported for pacca-cortex-ui, then run `pacca sync` again",
  message: `pacca-cortex-ui: \`git merge -q --ff-only origin/dev\` in '${dir}' exited with status 128: ${MERGE_WORDS}`,
});

const authFailed = (repo: string) =>
  `fatal: Authentication failed for 'https://github.com/${TEST_ORG}/${repo}.git/'`;

describe("pacca sync from nothing", () => {
  it("makes the workspace -C names, clones and links every repository, runs the first alone, and never calls docker", () => {
    const sandbox = makeSandbox();
    const workspace = path.join(sandbox.cwd, "ws");
    const { status, stderr, stdout } = pacca(["sync", "-C", "ws"], { sandbox });
    const { shaOf } = makeRepos(sandbox);
    const width = Math.max(...REPO_NAMES.map((repo) => repo.length));

    const calls = gitCalls(sandbox).filter(
      ({ args }) => reposIn(args, workspace).length > 0
    );

    const firstOther = calls.findIndex(
      ({ args }) => !reposIn(args, workspace).includes("pacca-control-plane")
    );

    expect({
      status,
      stderr,
      stdout,
      cloned: calls
        .filter(({ args }) => subcommandOf(args) === "clone")
        .flatMap(({ args }) => args.slice(-2, -1))
        .toSorted(),
      docker: dockerCalls(sandbox),
      firstAlone: calls
        .slice(0, firstOther)
        .map(({ args }) => subcommandOf(args)),
      ignore: readFileSync(path.join(workspace, ".ignore"), "utf-8"),
      links: REPO_NAMES.map((repo) => linkOf(workspace, repo)),
    }).toStrictEqual({
      cloned: REPO_NAMES.map(
        (repo) => `https://github.com/${TEST_ORG}/${repo}.git`
      ).toSorted(),
      docker: [],
      firstAlone: ["clone", "fetch", "ls-remote"],
      ignore: IGNORED,
      links: REPO_NAMES.map((repo) => `../../${repo}`),
      status: 0,
      stderr: headerOf("ws"),
      stdout: lines(
        ...REPO_NAMES.map(
          (repo) =>
            `✓ ${repo.padEnd(width)}  dev  ${shaOf(path.join(workspace, repo))}`
        )
      ),
    });
  });

  it("reaches origin for one repository at a time with --jobs 1", () => {
    const sandbox = makeSandbox();
    const workspace = path.join(sandbox.cwd, "ws");

    pacca(
      [
        "sync",
        "-C",
        "ws",
        "--jobs",
        "1",
        "cortex-api",
        "cortex-ui",
        "requirements",
      ],
      { sandbox }
    );

    expect(
      gitCalls(sandbox).flatMap(({ args }) =>
        ["clone", "fetch", "ls-remote"].includes(subcommandOf(args))
          ? reposIn(args, workspace)
          : []
      )
    ).toStrictEqual(
      [CORTEX_API, CORTEX_UI, "pacca-requirements"].flatMap((repo) => [
        repo,
        repo,
        repo,
      ])
    );
  });

  it.each([{ jobs: "1" }, { jobs: "4" }])(
    "writes rows in table order with --jobs $jobs, whatever order the repositories are named in",
    ({ jobs }) => {
      const sandbox = makeSandbox();

      const { stdout } = pacca(
        [
          "sync",
          "-C",
          "ws",
          "--jobs",
          jobs,
          "agent-runner",
          "cortex-ui",
          "control-plane",
          "requirements",
        ],
        { sandbox }
      );

      expect(
        stdout.split("\n").flatMap((line) => line.split(" ").slice(1, 2))
      ).toStrictEqual([
        "pacca-control-plane",
        "pacca-cortex-ui",
        "pacca-requirements",
        "pacca-agent-runner",
      ]);
    }
  );
});

describe("pacca sync", () => {
  it("gives one envelope on stdout with --json, and no rows", () => {
    const { dirs, repos, sandbox } = clonesOf([CORTEX_API, "dev"]);

    const { status, stderr, stdout } = pacca(["--json", "sync", "cortex-api"], {
      sandbox,
    });

    expect({ status, stderr, stdout }).toStrictEqual({
      status: 0,
      stderr: headerOf("."),
      stdout: `${JSON.stringify({
        schemaVersion: 1,
        command: "sync",
        ok: true,
        result: {
          repos: [
            {
              repo: CORTEX_API,
              branch: "dev",
              sha: repos.shaOf(dirs[0] ?? ""),
              how: { kind: "planned" },
            },
          ],
          left: [],
        },
      })}\n`,
    });
  });

  it("fetches, switches, and links only the repository it is given, and gives git no command in any other", () => {
    const { dirs, repos, sandbox } = clonesOf(
      [CORTEX_API, "local"],
      [CORTEX_UI, "local"]
    );

    const [api = "", ui = ""] = dirs;

    repos.link(CORTEX_UI, `../../${CORTEX_UI}`);

    const before = snapshotOf(ui);
    const { status } = pacca(["sync", CORTEX_API], { sandbox });
    const calls = gitCalls(sandbox);

    expect({
      status,
      apiBranch: branchIn(repos, api),
      links: [linkOf(sandbox.cwd, CORTEX_API), linkOf(sandbox.cwd, CORTEX_UI)],
      steps: ["fetch", "switch"].filter((step) =>
        calls.some(({ args }) => subcommandOf(args) === step)
      ),
      touched: [
        ...new Set(calls.flatMap(({ args }) => reposIn(args, sandbox.cwd))),
      ],
      uiUnchanged: snapshotOf(ui),
    }).toStrictEqual({
      apiBranch: "dev",
      links: [`../../${CORTEX_API}`, `../../${CORTEX_UI}`],
      status: 0,
      steps: ["fetch", "switch"],
      touched: [CORTEX_API],
      uiUnchanged: before,
    });
  });

  it("leaves dirty and diverged checkouts alone, lists them again at the end, and still exits 0", () => {
    const { dirs, repos, sandbox } = clonesOf(
      [CORTEX_API, "dev"],
      [CORTEX_UI, "dev"],
      [SYNAPSE_API, "dev"]
    );

    const [api = "", ui = "", synapse = ""] = dirs;

    repos.commit(api, "AHEAD");
    writeFileSync(path.join(ui, "README.md"), "changed\n");

    const tree = repos.git(synapse, ["rev-parse", "HEAD^{tree}"]).trim();

    const elsewhere = repos
      .git(synapse, ["commit-tree", tree, "-m", "elsewhere"])
      .trim();

    repos.git(synapse, ["reset", "--quiet", "--hard", elsewhere]);
    repos.git(synapse, ["switch", "--quiet", "--create", "side"]);

    const shas = [api, ui, synapse].map((dir) => repos.shaOf(dir));

    const { status, stdout } = pacca(
      ["sync", "cortex-api", "cortex-ui", "synapse-api"],
      { sandbox }
    );

    expect({
      status,
      stdout,
      changed: readFileSync(path.join(ui, "README.md"), "utf-8"),
      synapse: [branchIn(repos, synapse), repos.shaOf(synapse)],
    }).toStrictEqual({
      changed: "changed\n",
      status: 0,
      stdout: lines(
        `✓ pacca-cortex-api   dev  ${shas[0]}`,
        `! pacca-cortex-ui    dev  ${shas[1]}  uncommitted changes`,
        `! pacca-synapse-api  dev  ${shas[2]}  diverged from origin`,
        "",
        "pacca-cortex-ui: has uncommitted changes, on 'dev' but not fast-forwarded",
        "pacca-synapse-api: local 'dev' has diverged from origin/dev, left as is"
      ),
      synapse: ["dev", shas[2]],
    });
  });

  it("fast-forwards a branch that is behind origin", () => {
    const { dirs, repos, sandbox } = clonesOf([CORTEX_API, "local"]);
    const [dir = ""] = dirs;

    repos.git(dir, ["reset", "--quiet", "--hard", "origin/dev"]);

    const { status, stdout } = pacca(["sync", "cortex-api"], {
      sandbox,
      env: { PACCA_BRANCH: "local" },
    });

    const latest = originSha(repos, dir, "local");

    expect({ status, stdout, sha: repos.shaOf(dir) }).toStrictEqual({
      sha: latest,
      status: 0,
      stdout: lines(`✓ pacca-cortex-api  local  ${latest}`),
    });
  });

  it("stops at a link slot that is not a symlink, before it changes any checkout", () => {
    const { dirs, repos, sandbox } = clonesOf([CORTEX_API, "local"]);
    const [dir = ""] = dirs;
    const slot = path.join(sandbox.cwd, ".pacca", "checkouts", CORTEX_API);

    writeFileSync(slot, "mine\n");

    expect({
      ...pacca(["--quiet", "sync", "cortex-api"], { sandbox }),
      branch: branchIn(repos, dir),
      slot: readFileSync(slot, "utf-8"),
    }).toStrictEqual({
      branch: "local",
      slot: "mine\n",
      status: 1,
      stderr: problemText(
        "PACCA_LINK_BLOCKED",
        `'${slot}' is not a symlink, so pacca cannot point it at a checkout`,
        `move '${slot}' aside, ${AGAIN}`
      ),
      stdout: "",
    });
  });

  it("names a directory in a repository's place that is not a git repository", () => {
    const sandbox = makeSandbox();
    const dir = path.join(sandbox.cwd, "ws", CORTEX_API);

    mkdirSync(dir, { recursive: true });

    expect({
      ...pacca(["--quiet", "sync", "-C", "ws", "cortex-api"], { sandbox }),
      entries: readdirSync(dir),
    }).toStrictEqual({
      entries: [],
      status: 1,
      stderr: problemText(
        "PACCA_CLONE_UNUSABLE",
        `pacca-cortex-api: '${dir}' exists but is not a git repository`,
        `move '${dir}' aside, ${AGAIN}`
      ),
      stdout: "",
    });
  });

  it("stops quietly with exit 141 when stdout's reader goes away, and lets go of the lock", async () => {
    const { sandbox } = clonesOf([CORTEX_API, "dev"]);

    const child = spawn(process.execPath, [MAIN, "sync", "cortex-api"], {
      ...processOptions({ sandbox }),
      stdio: ["ignore", "pipe", "pipe"],
    });

    child.stdout.destroy();

    const [stderr] = await Promise.all([
      text(child.stderr),
      once(child, "close"),
    ]);

    expect({
      stderr,
      locked: existsSync(lockOf(sandbox)),
      status: child.exitCode,
    }).toStrictEqual({ locked: false, status: 141, stderr: headerOf(".") });
  });

  it.each([
    { args: [], header: headerOf(".") },
    { args: ["--quiet"], header: "" },
  ])(
    "prints the rows done before a step in phase 2 failed, git's own words, then the error, with $args",
    ({ args, header }) => {
      const { dirs, repos, sandbox } = clonesOf(
        [CORTEX_API, "dev"],
        [CORTEX_UI, "dev"]
      );

      const [api = "", ui = ""] = dirs;
      const { fix, message } = mergeFailed(ui);

      expect(
        pacca([...args, "sync", "cortex-api", "cortex-ui"], {
          sandbox,
          env: FAILING_MERGE,
        })
      ).toStrictEqual({
        status: 1,
        stderr: `${header}${MERGE_REFUSED}\n${problemText("PACCA_GIT_FAILED", message, fix)}`,
        stdout: lines(`✓ pacca-cortex-api  dev  ${repos.shaOf(api)}`),
      });
    }
  );

  it("keeps the rows done before phase 2 failed in the --json envelope", () => {
    const { dirs, repos, sandbox } = clonesOf(
      [CORTEX_API, "dev"],
      [CORTEX_UI, "dev"]
    );

    const [api = "", ui = ""] = dirs;

    const { status, stdout } = pacca(
      ["--json", "sync", "cortex-api", "cortex-ui"],
      { sandbox, env: FAILING_MERGE }
    );

    const envelope: unknown = JSON.parse(stdout);

    expect({ envelope, status }).toStrictEqual({
      envelope: {
        command: "sync",
        errors: [{ code: "PACCA_GIT_FAILED", ...mergeFailed(ui) }],
        ok: false,
        result: {
          left: [],
          repos: [
            {
              branch: "dev",
              how: { kind: "planned" },
              repo: CORTEX_API,
              sha: repos.shaOf(api),
            },
          ],
        },
        schemaVersion: 1,
      },
      status: 1,
    });
  });

  it("links a checkout relative to the workspace when -C reaches the workspace through a symlink", () => {
    const { sandbox } = clonesOf([CORTEX_API, "dev"]);
    const alias = path.join(sandbox.root, "alias");

    symlinkSync(sandbox.cwd, alias);

    const { status } = pacca(["sync", "-C", alias, "cortex-api"], {
      sandbox,
    });

    expect({ status, link: linkOf(sandbox.cwd, CORTEX_API) }).toStrictEqual({
      link: `../../${CORTEX_API}`,
      status: 0,
    });
  });
});

describe("pacca sync --use", () => {
  it("uses a branch that exists only locally as it is", () => {
    const { dirs, repos, sandbox } = clonesOf([CORTEX_API, "dev"]);
    const [dir = ""] = dirs;

    repos.git(dir, ["switch", "--quiet", "--create", "mine"]);
    repos.commit(dir, "MINE");

    const sha = repos.shaOf(dir);

    repos.git(dir, ["switch", "--quiet", "dev"]);

    const { status, stdout } = pacca(
      ["sync", "cortex-api", "--use", "cortex-api=mine"],
      { sandbox }
    );

    expect({ status, stdout, branch: branchIn(repos, dir) }).toStrictEqual({
      branch: "mine",
      status: 0,
      stdout: lines(`✓ pacca-cortex-api  mine  ${sha}  --use, not on origin`),
    });
  });

  it("takes PACCA_USE for one run, and switches a plain clone back to the default branch on the next", () => {
    const { dirs, repos, sandbox } = clonesOf([CORTEX_API, "dev"]);
    const [dir = ""] = dirs;

    const pinned = pacca(["sync", "cortex-api"], {
      sandbox,
      env: { PACCA_USE: "cortex-api=feature/x" },
    });

    const pinnedBranch = branchIn(repos, dir);
    const next = pacca(["sync", "cortex-api"], { sandbox });

    expect({
      branches: [pinnedBranch, branchIn(repos, dir)],
      stdout: [pinned.stdout, next.stdout],
    }).toStrictEqual({
      branches: ["feature/x", "dev"],
      stdout: [
        lines(
          `✓ pacca-cortex-api  feature/x  ${originSha(repos, dir, "feature/x")}  --use`
        ),
        lines(`✓ pacca-cortex-api  dev  ${originSha(repos, dir, "dev")}`),
      ],
    });
  });

  it("tracks a pinned branch that only origin has, even where git is told not to guess", () => {
    const { dirs, repos, sandbox } = clonesOf([CORTEX_API, "dev"]);
    const [dir = ""] = dirs;

    const { status } = pacca(
      ["sync", "cortex-api", "--use", "cortex-api=feature/x"],
      {
        sandbox,
        env: {
          GIT_CONFIG_COUNT: "2",
          GIT_CONFIG_KEY_1: "checkout.guess",
          GIT_CONFIG_VALUE_1: "false",
        },
      }
    );

    expect({
      status,
      branch: branchIn(repos, dir),
      upstream: repos
        .git(dir, ["rev-parse", "--abbrev-ref", "feature/x@{upstream}"])
        .trim(),
    }).toStrictEqual({
      branch: "feature/x",
      status: 0,
      upstream: "origin/feature/x",
    });
  });

  it("lets a --use flag win over PACCA_USE for the same repository", () => {
    const { dirs, repos, sandbox } = clonesOf([CORTEX_API, "dev"]);
    const [dir = ""] = dirs;

    const { status } = pacca(
      ["sync", "cortex-api", "--use", "cortex-api=feature/x"],
      { sandbox, env: { PACCA_USE: "cortex-api=local" } }
    );

    expect({ status, branch: branchIn(repos, dir) }).toStrictEqual({
      branch: "feature/x",
      status: 0,
    });
  });

  it("calls a branch that exists nowhere an error, not a reason to fall back", () => {
    const { dirs, repos, sandbox } = clonesOf([CORTEX_API, "dev"]);
    const [dir = ""] = dirs;

    const run = pacca(["sync", "cortex-api", "--use", "cortex-api=nowhere"], {
      sandbox,
      env: { PACCA_FALLBACK_BRANCH: "local" },
    });

    expect({ ...run, branch: branchIn(repos, dir) }).toStrictEqual({
      branch: "dev",
      status: 1,
      stderr: `${headerOf(".", { fallback: "local" })}${problemText(
        "PACCA_BRANCH_MISSING",
        "pacca-cortex-api: the branch 'nowhere' it was pinned to is neither on origin nor a local branch",
        `check the branch given for pacca-cortex-api in --use or PACCA_USE, or push 'nowhere' to origin, ${AGAIN}`
      )}`,
      stdout: "",
    });
  });

  it.each([
    { use: "cortx-api=dev", name: "a misspelt repository" },
    { use: "cortex-api", name: "a malformed pair" },
    { use: "cortex-api=-x", name: "a branch that looks like an option" },
  ])("refuses $name as a usage error, and makes nothing", ({ use }) => {
    const sandbox = makeSandbox();

    const { status, stderr } = pacca(
      ["sync", "-C", "ws", "cortex-api", "--use", use],
      { sandbox }
    );

    expect({
      status,
      code: /^\[(?<code>\w+)\]/u.exec(stderr)?.groups?.code,
      made: existsSync(path.join(sandbox.cwd, "ws")),
    }).toStrictEqual({ code: "PACCA_INVALID_SETTING", made: false, status: 2 });
  });
});

const leftBehind = (ws: string) => {
  mkdirSync(path.join(ws, ".pacca"), { recursive: true });
  writeFileSync(path.join(ws, ".ignore"), "mine\n");
};

describe("the workspace sync makes", () => {
  it.each([
    { name: "a missing directory", dirs: [], ignore: IGNORED, kept: [] },
    { name: "an empty directory", dirs: ["ws"], ignore: IGNORED, kept: [] },
    {
      name: "a directory a failed sync left, keeping its .ignore",
      dirs: ["ws/.pacca"],
      ignore: "mine\n",
      kept: ["ws/.ignore"],
    },
  ] as const)("is made in $name that -C names", ({ dirs, ignore, kept }) => {
    const sandbox = makeSandbox();
    const ws = path.join(sandbox.cwd, "ws");

    for (const dir of dirs) {
      mkdirSync(path.join(sandbox.cwd, dir), { recursive: true });
    }

    for (const file of kept) {
      writeFileSync(path.join(sandbox.cwd, file), "mine\n");
    }

    const { status } = pacca(["sync", "-C", "ws", "cortex-api"], {
      sandbox,
    });

    expect({
      status,
      ignore: readFileSync(path.join(ws, ".ignore"), "utf-8"),
      link: linkOf(ws, CORTEX_API),
    }).toStrictEqual({ ignore, link: `../../${CORTEX_API}`, status: 0 });
  });

  it("is locked once made, and the lock goes when a stop signal comes", async () => {
    const sandbox = makeSandbox();
    const lock = path.join(sandbox.cwd, "ws", ".pacca", "lock");

    const { child, finished } = startPacca(["sync", "-C", "ws", "cortex-api"], {
      sandbox,
      env: { PACCA_TEST_GIT_SLOW: "clone" },
    });

    await napping(sandbox, "git");

    const held = readFileSync(path.join(lock, "pid"), "utf-8");

    child.kill("SIGTERM");

    expect({
      ...(await finished),
      held,
      locked: existsSync(lock),
      signals: readState(sandbox, "git", "signals"),
    }).toStrictEqual({
      held: `${child.pid}\n`,
      locked: false,
      signals: "TERM\n",
      status: 143,
      stderr: `${headerOf("ws")}${STOPPING}`,
      stdout: "",
    });
  });

  it("is still found as a workspace after its first sync cannot reach origin", () => {
    const sandbox = makeSandbox();

    const failed = pacca(["--quiet", "sync", "-C", "ws", "cortex-api"], {
      sandbox,
      env: {
        PACCA_TEST_GIT_FAIL: "clone",
        PACCA_TEST_GIT_MESSAGE: authFailed(CORTEX_API),
      },
    });

    const found = pacca(["--json", "status"], {
      sandbox,
      cwd: path.join(sandbox.cwd, "ws"),
    });

    expect([failed.status, found.status]).toStrictEqual([1, 0]);
  });

  it("is made in a directory PACCA_WORKSPACE names", () => {
    const sandbox = makeSandbox();
    const ws = path.join(sandbox.root, "elsewhere");

    const { status, stderr } = pacca(["sync", "cortex-api"], {
      sandbox,
      env: { PACCA_WORKSPACE: ws },
    });

    expect({ status, stderr, link: linkOf(ws, CORTEX_API) }).toStrictEqual({
      link: `../../${CORTEX_API}`,
      status: 0,
      stderr: headerOf("../elsewhere"),
    });
  });

  it("is refused in a directory that holds anything else, and nothing is made", () => {
    const sandbox = makeSandbox();
    const ws = path.join(sandbox.cwd, "ws");

    leftBehind(ws);
    writeFileSync(path.join(ws, "notes.txt"), "keep\n");

    expect({
      ...pacca(["sync", "-C", "ws", "cortex-api"], { sandbox }),
      entries: readdirSync(ws).toSorted(),
    }).toStrictEqual({
      entries: [".ignore", ".pacca", "notes.txt"],
      status: 2,
      stderr: problemText(
        "PACCA_CANNOT_MAKE_WORKSPACE",
        `'${ws}', from -C, is not a workspace, and pacca makes one only in a directory that is missing, empty, or left by a sync that failed, but it holds 'notes.txt'`,
        "give -C a directory that is missing, empty, or a workspace, or move those entries aside"
      ),
      stdout: "",
    });
  });

  it("says why it cannot be made under a file", () => {
    const sandbox = makeSandbox();
    const ws = path.join(sandbox.cwd, "file", "ws");

    writeFileSync(path.join(sandbox.cwd, "file"), "");

    expect(
      pacca(["sync", "-C", "file/ws", "cortex-api"], { sandbox })
    ).toStrictEqual({
      status: 2,
      stderr: `${headerOf("file/ws")}${problemText(
        "PACCA_CANNOT_MAKE_WORKSPACE",
        `'${ws}', from -C, does not exist, and pacca cannot make it`,
        "fix what the cause below says, or give -C another directory"
      )}caused by: Error: ENOTDIR: not a directory, mkdir '${ws}'\n`,
      stdout: "",
    });
  });
});
