import { describe, expect, it } from "vite-plus/test";

import { BranchSchema } from "./branch.ts";
import type { RepoName } from "./repos.ts";
import type {
  Checkout,
  Hint,
  Layout,
  RepoStatus,
  StatusResult,
  Worktree,
} from "./results.ts";
import { renderHints, renderStatus, renderStatusRows } from "./status-view.ts";
import { plainStyles } from "./styles.ts";
import type { Styles } from "./styles.ts";

const tagged = (tag: string) => (text: string) => `<${tag}>${text}</${tag}>`;

const TAGGED: Styles = {
  bold: tagged("bold"),
  dim: tagged("dim"),
  green: tagged("green"),
  magenta: tagged("magenta"),
  red: tagged("red"),
  teal: tagged("teal"),
  yellow: tagged("yellow"),
};

const checkout = (
  sha: string,
  branch: string | null,
  overrides: Partial<Checkout> = {}
) =>
  ({
    ahead: 0,
    behind: 0,
    branch,
    dir: branch ?? "detached",
    sha,
    state: "clean",
    ...overrides,
  }) satisfies Checkout;

const linked = (
  repo: RepoName,
  layout: Layout,
  link: string,
  running: Checkout | null,
  others: readonly Worktree[] = []
) => ({ layout, link, others, repo, running }) satisfies RepoStatus;

const unlinked = (repo: RepoName) =>
  ({
    repo,
    layout: null,
    link: null,
    others: [],
    running: null,
  }) satisfies RepoStatus;

const resultOf = (repos: readonly RepoStatus[], hints: readonly Hint[] = []) =>
  ({
    hints,
    repos,
    branch: BranchSchema.parse("dev"),
    fallback: BranchSchema.parse("main"),
    workspace: "/work",
  }) satisfies StatusResult;

const FEATURE_HINT = {
  branch: "feature/x",
  checkedOut: ["pacca-control-plane", "pacca-cortex-api"],
  commands: [
    ["pacca", "link", "pacca-control-plane", "feature/x"],
    ["pacca", "up"],
  ],
  running: ["pacca-cortex-api"],
} satisfies Hint;

const WORKSPACE = resultOf(
  [
    linked(
      "pacca-control-plane",
      "bare",
      "../../pacca-control-plane/dev",
      checkout("1111111", "dev"),
      [
        checkout("2222222", "feature/x", {
          ahead: null,
          behind: null,
          dir: "feature_x",
        }),
        { branch: "old", dir: "old", state: "gone" },
      ]
    ),
    linked(
      "pacca-infrastructure",
      "clone",
      "../../pacca-infrastructure",
      checkout("3333333", "dev", {
        ahead: 2,
        behind: 3,
        dir: "",
        state: "dirty",
      })
    ),
    linked(
      "pacca-cortex-api",
      "bare",
      "../../pacca-cortex-api/fx",
      checkout("4444444", "feature/x", { behind: 1, dir: "fx" })
    ),
    unlinked("pacca-cortex-ui"),
    linked(
      "pacca-synapse-api",
      "bare",
      "/elsewhere/synapse",
      checkout("5555555", "dev", { dir: "../../elsewhere/synapse" })
    ),
    linked("pacca-synapse-ui", "bare", "../../pacca-synapse-ui/gone", null),
    linked(
      "pacca-connector-code",
      "bare",
      "../../pacca-connector-code/dev",
      checkout("6666666", null, { ahead: null, behind: null, dir: "dev" })
    ),
  ],
  [FEATURE_HINT]
);

const summaryOf = (repos: readonly RepoStatus[]) =>
  renderStatus(resultOf(repos), plainStyles).split("\n\n")[1];

describe(renderStatus, () => {
  it("shows an aligned row for each repository, other worktrees under it, then the summary and the hints", () => {
    expect(renderStatus(WORKSPACE, plainStyles)).toBe(
      [
        "pacca-control-plane   dev         1111111  clean",
        "  ○                   feature/x   2222222  clean",
        "  ○                   old                  gone",
        "pacca-infrastructure  dev         3333333  dirty  ↑2 ↓3",
        "pacca-cortex-api      feature/x   4444444  clean  ↓1     in fx/",
        "pacca-cortex-ui       missing",
        "pacca-synapse-api     dev         5555555  clean         → /elsewhere/synapse",
        "pacca-synapse-ui      missing                            → ../../pacca-synapse-ui/gone",
        "pacca-connector-code  (detached)  6666666  clean         in dev/",
        "",
        "7 repositories: 4 clean, 1 dirty, and 2 missing. 1 runs a branch other than 'dev'.",
        "1 has worktrees the stack is not running (○).",
        "2 are behind origin (as of the last fetch): pacca-infrastructure and pacca-cortex-api.",
        "",
        "  feature/x has a worktree in pacca-control-plane and pacca-cortex-api,",
        "  but the stack runs it only in pacca-cortex-api. To run it in both:",
        "    pacca link pacca-control-plane feature/x",
        "    pacca up",
        "",
      ].join("\n")
    );
  });

  it("colours a branch other than the default, dirty, a behind count, missing, and gone, and dims other worktrees", () => {
    expect(renderStatus(WORKSPACE, TAGGED).split("\n")).toStrictEqual(
      expect.arrayContaining([
        "pacca-control-plane   dev         1111111  clean",
        "<dim>  ○                   <magenta>feature/x</magenta>   2222222  clean</dim>",
        "<dim>  ○                   <magenta>old</magenta>                  <red>gone</red></dim>",
        "pacca-infrastructure  dev         3333333  <yellow>dirty</yellow>  ↑2 <yellow>↓3</yellow>",
        "pacca-cortex-ui       <red>missing</red>",
        "  <magenta>feature/x</magenta> has a worktree in pacca-control-plane and pacca-cortex-api,",
        "    <bold>pacca up</bold>",
      ])
    );
  });

  it.each([
    {
      name: "every repository is clean",
      repos: [
        linked("pacca-cortex-api", "clone", "../../a", checkout("1", "dev")),
        linked("pacca-cortex-ui", "clone", "../../b", checkout("2", "dev")),
      ],
      summary: "2 repositories, all clean.\n",
    },
    {
      name: "there is one repository",
      repos: [
        linked("pacca-cortex-api", "clone", "../../a", checkout("1", "dev")),
      ],
      summary: "1 repository: 1 clean.\n",
    },
    {
      name: "the one repository is missing",
      repos: [unlinked("pacca-cortex-api")],
      summary: "1 repository: 1 missing.\n",
    },
    {
      name: "both run another branch, and both have other worktrees",
      repos: [
        linked("pacca-cortex-api", "bare", "../../a", checkout("1", "x"), [
          checkout("2", "dev"),
        ]),
        linked("pacca-cortex-ui", "bare", "../../b", checkout("3", "y"), [
          checkout("4", "dev"),
        ]),
      ],
      summary:
        "2 repositories, all clean. 2 run a branch other than 'dev'.\n2 have worktrees the stack is not running (○).\n",
    },
    {
      name: "one repository is one commit behind, and another is only ahead",
      repos: [
        linked(
          "pacca-cortex-api",
          "clone",
          "../../a",
          checkout("1", "dev", { behind: 1 })
        ),
        linked(
          "pacca-cortex-ui",
          "clone",
          "../../b",
          checkout("2", "dev", { ahead: 4 })
        ),
      ],
      summary:
        "2 repositories, all clean.\npacca-cortex-api is 1 commit behind origin (as of the last fetch).\n",
    },
    {
      name: "one repository is several commits behind",
      repos: [
        linked(
          "pacca-cortex-api",
          "clone",
          "../../a",
          checkout("1", "dev", { behind: 3 })
        ),
      ],
      summary:
        "1 repository: 1 clean.\npacca-cortex-api is 3 commits behind origin (as of the last fetch).\n",
    },
  ])("words the summary when $name", ({ repos, summary }) => {
    expect(summaryOf(repos)).toBe(summary);
  });

  it("shows a branch with no commit, a checkout at the workspace itself, a count ahead alone, and a gone worktree's directory", () => {
    expect(
      renderStatusRows(
        resultOf([
          linked(
            "pacca-cortex-api",
            "bare",
            "../../pacca-cortex-api/dev",
            checkout("", "dev", { ahead: 2, sha: null }),
            [{ branch: "old", dir: "old-dir", state: "gone" }]
          ),
          linked(
            "pacca-cortex-ui",
            "bare",
            "../..",
            checkout("7777777", "dev", { dir: ".." })
          ),
        ]),
        plainStyles
      )
    ).toBe(
      [
        "pacca-cortex-api  dev           clean  ↑2",
        "  ○               old           gone       in old-dir/",
        "pacca-cortex-ui   dev  7777777  clean      → ../..",
        "",
      ].join("\n")
    );
  });

  it("ends after the summary when there are no hints", () => {
    expect(
      renderStatus(
        resultOf([
          linked("pacca-cortex-api", "clone", "../../a", checkout("1", "dev")),
        ]),
        plainStyles
      )
    ).toBe("pacca-cortex-api  dev  1  clean\n\n1 repository: 1 clean.\n");
  });
});

describe(renderStatusRows, () => {
  it("shows the rows alone, for a status that stopped part way", () => {
    expect(
      renderStatusRows(
        resultOf([
          linked("pacca-cortex-api", "clone", "../../a", checkout("1", "dev")),
          unlinked("pacca-cortex-ui"),
        ]),
        plainStyles
      )
    ).toBe("pacca-cortex-api  dev      1  clean\npacca-cortex-ui   missing\n");
  });
});

describe(renderHints, () => {
  it("says all of them for three repositories, and quotes a workspace that needs it", () => {
    expect(
      renderHints(
        [
          {
            branch: "feature/x",
            checkedOut: [
              "pacca-cortex-api",
              "pacca-cortex-ui",
              "pacca-synapse-api",
            ],
            commands: [
              [
                "pacca",
                "-C",
                "/my work",
                "link",
                "pacca-cortex-ui",
                "feature/x",
              ],
              ["pacca", "-C", "/my work", "up"],
            ],
            running: ["pacca-cortex-api", "pacca-synapse-api"],
          },
          { ...FEATURE_HINT, branch: "other" },
        ],
        plainStyles
      )
    ).toBe(
      [
        "  feature/x has a worktree in pacca-cortex-api, pacca-cortex-ui, and pacca-synapse-api,",
        "  but the stack runs it only in pacca-cortex-api and pacca-synapse-api. To run it in all of them:",
        "    pacca -C '/my work' link pacca-cortex-ui feature/x",
        "    pacca -C '/my work' up",
        "",
        "  other has a worktree in pacca-control-plane and pacca-cortex-api,",
        "  but the stack runs it only in pacca-cortex-api. To run it in both:",
        "    pacca link pacca-control-plane feature/x",
        "    pacca up",
        "",
      ].join("\n")
    );
  });
});
