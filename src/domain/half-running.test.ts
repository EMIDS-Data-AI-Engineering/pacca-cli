import { describe, expect, it } from "vite-plus/test";

import { BranchSchema } from "./branch.ts";
import { halfRunning, hintsLeftOutNote } from "./half-running.ts";
import type { RepoName } from "./repos.ts";
import type {
  Checkout,
  GoneWorktree,
  Layout,
  RepoStatus,
  Worktree,
} from "./results.ts";

const checkout = (branch: string | null) =>
  ({
    branch,
    dir: branch?.replaceAll("/", "_") ?? "detached",
    sha: "abc1234",
    state: "clean",
    ahead: 0,
    behind: 0,
  }) satisfies Checkout;

const gone = (branch: string) =>
  ({
    branch,
    dir: branch.replaceAll("/", "_"),
    state: "gone",
  }) satisfies GoneWorktree;

const repoOf = (
  repo: RepoName,
  layout: Layout,
  running: Checkout | null,
  others: readonly Worktree[] = []
) =>
  running === null
    ? ({ layout, others, repo, link: null, running: null } satisfies RepoStatus)
    : ({
        layout,
        others,
        repo,
        running,
        link: `../../${repo}/${running.dir}`,
      } satisfies RepoStatus);

const hintsFor = (
  repos: readonly RepoStatus[],
  workspaceFlag: string | null = null
) =>
  halfRunning({
    branch: BranchSchema.parse("dev"),
    fallback: BranchSchema.parse("main"),
    repos,
    workspaceFlag,
  });

describe(halfRunning, () => {
  it("names the branch, the repositories that have it and run it, and the commands that run it everywhere", () => {
    expect(
      hintsFor([
        repoOf("pacca-control-plane", "bare", checkout("dev")),
        repoOf("pacca-cortex-api", "bare", checkout("feature/x")),
        repoOf("pacca-cortex-ui", "bare", checkout("dev"), [
          checkout("feature/x"),
        ]),
        repoOf("pacca-synapse-api", "bare", checkout("dev"), [
          checkout("feature/x"),
        ]),
      ])
    ).toStrictEqual([
      {
        branch: "feature/x",
        checkedOut: [
          "pacca-cortex-api",
          "pacca-cortex-ui",
          "pacca-synapse-api",
        ],
        running: ["pacca-cortex-api"],
        commands: [
          ["pacca", "link", "pacca-cortex-ui", "feature/x"],
          ["pacca", "link", "pacca-synapse-api", "feature/x"],
          ["pacca", "up"],
        ],
      },
    ]);
  });

  it("puts -C and the workspace in each command when it is given", () => {
    const [hint] = hintsFor(
      [
        repoOf("pacca-cortex-api", "bare", checkout("feature/x")),
        repoOf("pacca-cortex-ui", "bare", checkout("dev"), [
          checkout("feature/x"),
        ]),
      ],
      "/work space"
    );

    expect(hint?.commands).toStrictEqual([
      ["pacca", "-C", "/work space", "link", "pacca-cortex-ui", "feature/x"],
      ["pacca", "-C", "/work space", "up"],
    ]);
  });

  it("gives one hint per branch, sorted by name", () => {
    const branches = ["zeta", "alpha", "Beta"];

    const hints = hintsFor([
      repoOf(
        "pacca-cortex-api",
        "bare",
        checkout("dev"),
        branches.map(checkout)
      ),
      repoOf(
        "pacca-cortex-ui",
        "bare",
        checkout("zeta"),
        branches.map(checkout)
      ),
      repoOf("pacca-synapse-api", "bare", checkout("alpha")),
      repoOf("pacca-synapse-ui", "bare", checkout("Beta")),
    ]);

    expect(hints.map(({ branch }) => branch)).toStrictEqual([
      "Beta",
      "alpha",
      "zeta",
    ]);
  });

  it.each([
    {
      name: "the branch runs nowhere",
      repos: [
        repoOf("pacca-cortex-api", "bare", checkout("dev"), [
          checkout("feature/x"),
        ]),
        repoOf("pacca-cortex-ui", "bare", checkout("dev"), [
          checkout("feature/x"),
        ]),
      ],
    },
    {
      name: "it runs everywhere it is checked out",
      repos: [
        repoOf("pacca-cortex-api", "bare", checkout("feature/x")),
        repoOf("pacca-cortex-ui", "bare", checkout("feature/x")),
        repoOf("pacca-synapse-api", "bare", checkout("dev")),
      ],
    },
    {
      name: "only one repository has it",
      repos: [
        repoOf("pacca-cortex-api", "bare", checkout("feature/x")),
        repoOf("pacca-cortex-ui", "bare", checkout("dev")),
      ],
    },
    {
      name: "it is the default branch",
      repos: [
        repoOf("pacca-cortex-api", "bare", checkout("dev")),
        repoOf("pacca-cortex-ui", "bare", checkout("feature/x"), [
          checkout("dev"),
        ]),
      ],
    },
    {
      name: "it is the fallback branch",
      repos: [
        repoOf("pacca-cortex-api", "bare", checkout("main")),
        repoOf("pacca-cortex-ui", "bare", checkout("dev"), [checkout("main")]),
      ],
    },
    {
      name: "the other worktree's directory is gone",
      repos: [
        repoOf("pacca-cortex-api", "bare", checkout("feature/x")),
        repoOf("pacca-cortex-ui", "bare", checkout("dev"), [gone("feature/x")]),
      ],
    },
    {
      name: "its worktrees are detached",
      repos: [
        repoOf("pacca-cortex-api", "bare", checkout(null)),
        repoOf("pacca-cortex-ui", "bare", checkout("dev"), [checkout(null)]),
      ],
    },
    {
      name: "only a clone's other worktree has it",
      repos: [
        repoOf("pacca-cortex-api", "bare", checkout("feature/x")),
        repoOf("pacca-cortex-ui", "clone", checkout("dev"), [
          checkout("feature/x"),
        ]),
      ],
    },
  ])("gives no hint when $name", ({ repos }) => {
    expect(hintsFor(repos)).toStrictEqual([]);
  });

  it("counts a bare repository's worktree when its link is missing, so the hint links it", () => {
    expect(
      hintsFor([
        repoOf("pacca-cortex-api", "bare", checkout("feature/x")),
        repoOf("pacca-cortex-ui", "bare", null, [checkout("feature/x")]),
      ])
    ).toStrictEqual([
      {
        branch: "feature/x",
        checkedOut: ["pacca-cortex-api", "pacca-cortex-ui"],
        running: ["pacca-cortex-api"],
        commands: [
          ["pacca", "link", "pacca-cortex-ui", "feature/x"],
          ["pacca", "up"],
        ],
      },
    ]);
  });

  it("counts the branch a clone runs, and leaves out its other worktrees", () => {
    expect(
      hintsFor([
        repoOf("pacca-cortex-api", "bare", checkout("dev"), [
          checkout("feature/x"),
        ]),
        repoOf("pacca-cortex-ui", "clone", checkout("feature/x")),
        repoOf("pacca-synapse-api", "clone", checkout("dev"), [
          checkout("feature/x"),
        ]),
      ])
    ).toStrictEqual([
      {
        branch: "feature/x",
        checkedOut: ["pacca-cortex-api", "pacca-cortex-ui"],
        running: ["pacca-cortex-ui"],
        commands: [
          ["pacca", "link", "pacca-cortex-api", "feature/x"],
          ["pacca", "up"],
        ],
      },
    ]);
  });
});

describe(hintsLeftOutNote, () => {
  it("says git is not on PATH", () => {
    expect(
      hintsLeftOutNote({
        code: "PACCA_TOOL_MISSING",
        repos: [],
        tool: "git",
        variant: "up",
      })
    ).toBe("left out the half-running hints, because git is not on PATH");
  });

  it("names the git command, the repository, the directory, and git's words", () => {
    expect(
      hintsLeftOutNote({
        args: ["status", "--porcelain=v2"],
        code: "PACCA_GIT_FAILED",
        dir: "/ws/pacca-cortex-ui/local",
        exit: 128,
        repo: "pacca-cortex-ui",
        signal: null,
        tail: ["hint: ignore this", "fatal: not a git repository"],
        variant: "up",
      })
    ).toBe(
      "left out the half-running hints, because `git status --porcelain=v2` failed for pacca-cortex-ui in '/ws/pacca-cortex-ui/local': fatal: not a git repository"
    );
  });
});
