import {
  existsSync,
  lstatSync,
  mkdirSync,
  readFileSync,
  readlinkSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import path from "node:path";

import { describe, expect, it, vi } from "vite-plus/test";
import * as z from "zod";

import { dockerCalls } from "../support/calls.ts";
import {
  makeSandbox,
  makeWorkspaceSandbox,
  pacca,
  problemText,
  startPacca,
} from "../support/helpers.ts";
import type { Sandbox } from "../support/helpers.ts";
import { lockOf } from "../support/lock.ts";
import { napping, readState, STOPPING, WAITING } from "../support/naps.ts";
import { REPO_NAMES } from "../support/repos.ts";
import { makeStack } from "../support/stack.ts";
import { packagesNoteOf } from "../support/sync.ts";
import { makeRepos, snapshotOf } from "../support/workspaces.ts";

const CORTEX_API = "pacca-cortex-api";

const linkOf = ({ cwd }: Sandbox, repo = CORTEX_API) =>
  path.join(cwd, ".pacca", "checkouts", repo);

const heldBy = (sandbox: Sandbox) => readlinkSync(linkOf(sandbox));

const paragraphs = (...texts: readonly (readonly string[])[]) =>
  texts.map((lines) => lines.map((line) => `${line}\n`).join("")).join("\n");

const bareWorkspaceLinkedToDev = (branches: readonly string[] = ["dev"]) => {
  const sandbox = makeWorkspaceSandbox();
  const repos = makeRepos(sandbox);
  const dir = repos.bare(CORTEX_API, branches);

  repos.link(CORTEX_API, "../../pacca-cortex-api/dev");

  return { dir, repos, sandbox };
};

const LINKED_TO_LOCAL = paragraphs(
  [
    "pacca-cortex-api's link now holds ../../pacca-cortex-api/local, the checkout of local.",
    "It held ../../pacca-cortex-api/dev before.",
  ],
  [
    "To start the stack on it, run:",
    "  pacca up",
    "A running service keeps the old checkout until then.",
  ],
  [
    "A later sync that includes pacca-cortex-api puts it back on the default branch.",
    "To sync it and keep local, run:",
    "  pacca sync pacca-cortex-api --use pacca-cortex-api=local",
  ]
);

const StatusHints = z.object({
  result: z.object({
    hints: z.array(z.object({ commands: z.array(z.array(z.string())) })),
  }),
});

const hintsOf = (sandbox: Sandbox) =>
  StatusHints.parse(JSON.parse(pacca(["--json", "status"], { sandbox }).stdout))
    .result.hints;

const header = (branch: string) =>
  `==> Pointing pacca-cortex-api's link at ${branch}\n`;

const noCheckout = (branch: string, why: string, fix: string) => ({
  status: 1,
  stderr: `${header(branch)}${problemText("PACCA_NO_CHECKOUT", why, fix)}`,
  stdout: "",
});

describe("pacca link", () => {
  it("points a bare repository's link at its worktree on the branch, with a target relative to .pacca/checkouts/", () => {
    const { sandbox } = bareWorkspaceLinkedToDev(["dev", "local"]);

    expect({
      ...pacca(["link", "cortex-api", "local"], { sandbox }),
      held: heldBy(sandbox),
    }).toStrictEqual({
      held: "../../pacca-cortex-api/local",
      status: 0,
      stderr: header("local"),
      stdout: LINKED_TO_LOCAL,
    });
  });

  it("gives the repository, the branch, the checkout's real path, and both targets in --json", () => {
    const { sandbox } = bareWorkspaceLinkedToDev(["dev", "local"]);

    const { status, stdout } = pacca(
      ["--json", "link", "cortex-api", "local"],
      {
        sandbox,
      }
    );

    const envelope: unknown = JSON.parse(stdout);

    expect({ envelope, status }).toStrictEqual({
      envelope: {
        command: "link",
        ok: true,
        result: {
          branch: "local",
          checkout: path.join(sandbox.cwd, CORTEX_API, "local"),
          link: "../../pacca-cortex-api/local",
          previousLink: "../../pacca-cortex-api/dev",
          repo: CORTEX_API,
        },
        schemaVersion: 1,
      },
      status: 0,
    });
  });

  it("gives the next compose call the new checkout's real path in the repository's variable", () => {
    const sandbox = makeStack(REPO_NAMES.filter((repo) => repo !== CORTEX_API));
    const repos = makeRepos(sandbox);

    repos.bare(CORTEX_API, ["dev", "local"]);
    repos.link(CORTEX_API, "../../pacca-cortex-api/dev");

    const linked = pacca(["link", "cortex-api", "local"], { sandbox });
    const listed = pacca(["ps"], { sandbox });

    expect({
      linked: linked.status,
      listed: listed.status,
      variables: [
        ...new Set(
          dockerCalls(sandbox)
            .filter(({ args }) => args[0] === "compose")
            .map(({ env }) => env.PACCA_CORTEX_API_DIR)
        ),
      ],
    }).toStrictEqual({
      linked: 0,
      listed: 0,
      variables: [path.join(sandbox.cwd, CORTEX_API, "local")],
    });
  });

  it("adds a worktree from origin/<branch> as of the last fetch, as a tracking branch even where git's config sets up none, while every fetch and ls-remote fails", () => {
    const { dir, repos, sandbox } = bareWorkspaceLinkedToDev();
    const fetched = repos.git(dir, ["rev-parse", "dev"]).trim();
    const worktree = path.join(dir, "feature_x");

    repos.git(dir, ["branch", "--quiet", "-D", "feature/x"]);
    repos.git(dir, ["update-ref", "refs/remotes/origin/feature/x", fetched]);

    const { status, stderr } = pacca(["link", "cortex-api", "feature/x"], {
      sandbox,
      env: {
        GIT_CONFIG_COUNT: "2",
        GIT_CONFIG_KEY_1: "branch.autoSetupMerge",
        GIT_CONFIG_VALUE_1: "false",
        PACCA_TEST_GIT_FAIL: "fetch ls-remote",
      },
    });

    expect({
      status,
      stderr,
      branch: repos.git(worktree, ["symbolic-ref", "--short", "HEAD"]).trim(),
      head: repos.git(worktree, ["rev-parse", "HEAD"]).trim(),
      held: heldBy(sandbox),
      upstream: repos
        .git(worktree, ["rev-parse", "--abbrev-ref", "@{upstream}"])
        .trim(),
    }).toStrictEqual({
      branch: "feature/x",
      head: fetched,
      held: "../../pacca-cortex-api/feature_x",
      status: 0,
      stderr: `${header("feature/x")}✓ pacca-cortex-api  added a worktree for feature/x at pacca-cortex-api/feature_x, tracking origin/feature/x as of the last fetch\n${packagesNoteOf(CORTEX_API)}`,
      upstream: "origin/feature/x",
    });
  });

  it("adds a worktree from the local branch when there is one", () => {
    const { dir, repos, sandbox } = bareWorkspaceLinkedToDev();
    const worktree = path.join(dir, "local");

    const { status, stderr } = pacca(["link", "cortex-api", "local"], {
      sandbox,
    });

    expect({
      status,
      stderr,
      branch: repos.git(worktree, ["symbolic-ref", "--short", "HEAD"]).trim(),
      head: repos.git(worktree, ["rev-parse", "HEAD"]).trim(),
      held: heldBy(sandbox),
    }).toStrictEqual({
      branch: "local",
      head: repos.git(dir, ["rev-parse", "refs/heads/local"]).trim(),
      held: "../../pacca-cortex-api/local",
      status: 0,
      stderr: `${header("local")}✓ pacca-cortex-api  added a worktree for local at pacca-cortex-api/local\n${packagesNoteOf(CORTEX_API)}`,
    });
  });

  it("leaves out the step header and the note of an added worktree under --quiet", () => {
    const { sandbox } = bareWorkspaceLinkedToDev();

    expect(
      pacca(["--quiet", "link", "cortex-api", "local"], { sandbox })
    ).toStrictEqual({ status: 0, stderr: "", stdout: LINKED_TO_LOCAL });
  });

  it("reaches the workspace through a symlink named by -C, writes a target relative to its real path, and carries -C in each command", () => {
    const { sandbox } = bareWorkspaceLinkedToDev();
    const alias = path.join(sandbox.root, "alias");

    symlinkSync(sandbox.cwd, alias);

    const { status, stdout } = pacca(
      ["-C", alias, "link", "cortex-api", "local"],
      {
        sandbox,
        cwd: sandbox.root,
      }
    );

    expect({
      status,
      commands: stdout.split("\n").filter((line) => line.startsWith("  pacca")),
      held: heldBy(sandbox),
    }).toStrictEqual({
      commands: [
        `  pacca -C ${alias} up`,
        `  pacca -C ${alias} sync pacca-cortex-api --use pacca-cortex-api=local`,
      ],
      held: "../../pacca-cortex-api/local",
      status: 0,
    });
  });

  it("points the link at a checkout outside the workspace by its absolute path", () => {
    const { dir, repos, sandbox } = bareWorkspaceLinkedToDev();
    const outside = path.join(sandbox.root, "elsewhere", "local");

    repos.git(dir, ["worktree", "add", "--quiet", outside, "local"]);

    const { status } = pacca(["link", "cortex-api", "local"], { sandbox });

    expect({ status, held: heldBy(sandbox) }).toStrictEqual({
      held: outside,
      status: 0,
    });
  });

  it("links a plain clone on the branch it is on, and says when there was no link before", () => {
    const sandbox = makeWorkspaceSandbox();

    makeRepos(sandbox).clone(CORTEX_API, "dev");

    expect({
      ...pacca(["link", "cortex-api", "dev"], { sandbox }),
      held: heldBy(sandbox),
    }).toStrictEqual({
      held: "../../pacca-cortex-api",
      status: 0,
      stderr: header("dev"),
      stdout: paragraphs(
        [
          "pacca-cortex-api's link now holds ../../pacca-cortex-api, the checkout of dev.",
          "There was no link before.",
        ],
        [
          "To start the stack on it, run:",
          "  pacca up",
          "A running service keeps the old checkout until then.",
        ]
      ),
    });
  });

  it("refuses another branch in a plain clone with the sync fix, and changes nothing", () => {
    const sandbox = makeWorkspaceSandbox();
    const repos = makeRepos(sandbox);
    const dir = repos.clone(CORTEX_API, "dev");

    repos.link(CORTEX_API, "../../pacca-cortex-api");

    const before = snapshotOf(dir);
    const run = pacca(["link", "cortex-api", "local"], { sandbox });

    expect({
      ...run,
      changed: snapshotOf(dir).size === before.size ? null : "files",
      held: heldBy(sandbox),
    }).toStrictEqual({
      ...noCheckout(
        "local",
        "pacca-cortex-api is a plain clone on 'dev', and `pacca link` can point it only at the branch it is on, not 'local'",
        "run `pacca sync pacca-cortex-api --use pacca-cortex-api=local`, which switches the clone to it and links it"
      ),
      changed: null,
      held: "../../pacca-cortex-api",
    });
    expect(snapshotOf(dir)).toStrictEqual(before);
  });

  it("refuses a branch that is neither local nor on origin, matching the branch's whole name, with the sync fix", () => {
    const { dir, sandbox } = bareWorkspaceLinkedToDev();

    expect({
      ...pacca(["link", "cortex-api", "feature"], { sandbox }),
      added: existsSync(path.join(dir, "feature")),
    }).toStrictEqual({
      ...noCheckout(
        "feature",
        "pacca-cortex-api has no branch 'feature': neither a local branch nor origin/feature as of the last fetch",
        "run `pacca sync pacca-cortex-api --use pacca-cortex-api=feature`, which fetches it and links it"
      ),
      added: false,
    });
  });

  it("refuses a repository with no clone, with the sync fix", () => {
    const sandbox = makeWorkspaceSandbox();

    expect(pacca(["link", "cortex-api", "dev"], { sandbox })).toStrictEqual(
      noCheckout(
        "dev",
        `pacca-cortex-api has no clone at '${path.join(sandbox.cwd, CORTEX_API)}'`,
        "run `pacca sync pacca-cortex-api --use pacca-cortex-api=dev`, which clones the repository and links it"
      )
    );
  });

  it("names a registered worktree whose directory is gone, and links once its fix has run", () => {
    const { dir, repos, sandbox } = bareWorkspaceLinkedToDev(["dev", "local"]);
    const worktree = path.join(dir, "local");

    rmSync(worktree, { recursive: true });

    const refused = pacca(["link", "cortex-api", "local"], { sandbox });

    repos.git(dir, ["worktree", "prune"]);

    const fixed = pacca(["link", "cortex-api", "local"], { sandbox });

    expect({
      refused,
      fixed: fixed.status,
      held: heldBy(sandbox),
    }).toStrictEqual({
      fixed: 0,
      held: "../../pacca-cortex-api/local",
      refused: noCheckout(
        "local",
        `pacca-cortex-api's worktree for 'local' at '${worktree}' is registered with git, but its directory is gone`,
        `run \`git -C ${dir} worktree prune\`, then run \`pacca link\` again`
      ),
    });
  });

  it("names a locked worktree whose directory is gone, says to mount it or unlock it, and links once that fix has run", () => {
    const { dir, repos, sandbox } = bareWorkspaceLinkedToDev(["dev", "local"]);
    const worktree = path.join(dir, "local");

    repos.git(dir, ["worktree", "lock", worktree]);
    rmSync(worktree, { recursive: true });

    const refused = pacca(["link", "cortex-api", "local"], { sandbox });

    repos.git(dir, ["worktree", "unlock", worktree]);
    repos.git(dir, ["worktree", "prune"]);

    const fixed = pacca(["link", "cortex-api", "local"], { sandbox });

    expect({
      refused,
      fixed: fixed.status,
      held: heldBy(sandbox),
    }).toStrictEqual({
      fixed: 0,
      held: "../../pacca-cortex-api/local",
      refused: noCheckout(
        "local",
        `pacca-cortex-api's worktree for 'local' at '${worktree}' is registered with git and locked, but its directory is gone`,
        `mount the drive or network share that holds '${worktree}', or, if it is gone for good, run \`git -C ${dir} worktree unlock ${worktree}\` and \`git -C ${dir} worktree prune\`, then run \`pacca link\` again`
      ),
    });
  });

  it.each([
    {
      kind: "a directory",
      make: (file: string) => {
        mkdirSync(file);
      },
    },
    {
      kind: "a file",
      make: (file: string) => {
        writeFileSync(file, "");
      },
    },
  ])(
    "refuses $kind where the link goes, before it adds a worktree",
    ({ make }) => {
      const sandbox = makeWorkspaceSandbox();
      const dir = makeRepos(sandbox).bare(CORTEX_API, ["dev"]);
      const link = linkOf(sandbox);

      make(link);

      expect({
        ...pacca(["link", "cortex-api", "local"], { sandbox }),
        added: existsSync(path.join(dir, "local")),
        symlink: lstatSync(link).isSymbolicLink(),
      }).toStrictEqual({
        added: false,
        status: 1,
        stderr: `${header("local")}${problemText(
          "PACCA_LINK_BLOCKED",
          `'${link}' is not a symlink, so pacca cannot point it at a checkout`,
          `move '${link}' aside, then run \`pacca link\` again`
        )}`,
        stdout: "",
        symlink: false,
      });
    }
  );

  it("says the link already holds the checkout, and leaves the link as it is", () => {
    const { sandbox } = bareWorkspaceLinkedToDev(["dev", "local"]);

    pacca(["link", "cortex-api", "local"], { sandbox });

    const before = lstatSync(linkOf(sandbox), { bigint: true });

    const { status, stdout } = pacca(["link", "cortex-api", "local"], {
      sandbox,
    });

    const after = lstatSync(linkOf(sandbox), { bigint: true });

    expect({
      status,
      first: stdout.split("\n", 1)[0],
      same: after.ino === before.ino && after.mtimeNs === before.mtimeNs,
    }).toStrictEqual({
      first:
        "pacca-cortex-api's link already holds ../../pacca-cortex-api/local, the checkout of local.",
      same: true,
      status: 0,
    });
  });

  it("makes .pacca/checkouts/ in a workspace of clones that has none", () => {
    const sandbox = makeSandbox();

    makeRepos(sandbox).clone(CORTEX_API, "dev");

    expect({
      status: pacca(["link", "cortex-api", "dev"], { sandbox }).status,
      held: heldBy(sandbox),
    }).toStrictEqual({ held: "../../pacca-cortex-api", status: 0 });
  });

  it("names git's words when git cannot add the worktree, and shows them again under --quiet", () => {
    const { dir, sandbox } = bareWorkspaceLinkedToDev();
    const taken = path.join(dir, "local");

    mkdirSync(taken);
    writeFileSync(path.join(taken, "NOTES.md"), "mine\n");

    const { status, stderr, stdout } = pacca(
      ["--quiet", "link", "cortex-api", "local"],
      { sandbox }
    );

    expect({ status, stdout, held: heldBy(sandbox) }).toStrictEqual({
      held: "../../pacca-cortex-api/dev",
      status: 1,
      stdout: "",
    });
    expect(stderr).toMatch(
      /^fatal: '.+\/local' already exists\n\[PACCA_GIT_FAILED\] pacca-cortex-api: `git worktree add --quiet .+\/local local` in '.+' exited with status 128: fatal: '.+\/local' already exists\n/u
    );
  });

  it("leaves no hint for a branch once the hint's link commands have run", () => {
    const sandbox = makeWorkspaceSandbox();
    const repos = makeRepos(sandbox);

    repos.bare("pacca-control-plane", ["dev", "local"]);
    repos.link("pacca-control-plane", "../../pacca-control-plane/dev");
    repos.bare(CORTEX_API, ["local"]);
    repos.link(CORTEX_API, "../../pacca-cortex-api/local");

    const [hint] = hintsOf(sandbox);

    const links =
      hint?.commands.filter((command) => command.includes("link")) ?? [];

    const statuses = links.map(
      ([, ...args]) => pacca(args, { sandbox }).status
    );

    expect({ links, statuses, after: hintsOf(sandbox) }).toStrictEqual({
      after: [],
      links: [["pacca", "link", "pacca-control-plane", "local"]],
      statuses: [0],
    });
  });
});

const slowGit = (more: Readonly<Record<string, string>> = {}) => ({
  ...more,
  PACCA_TEST_GIT_SLOW: "for-each-ref",
});

describe("a stop signal during link", () => {
  it("waits for a git call that will not stop, holding the lock, and on a second signal exits at once and lets the lock go", async () => {
    const { dir, sandbox } = bareWorkspaceLinkedToDev();

    const { child, finished } = startPacca(["link", "cortex-api", "local"], {
      sandbox,
      env: slowGit({ PACCA_TEST_GIT_IGNORE_TERM: "1" }),
    });

    await napping(sandbox, "git");
    child.kill("SIGINT");

    await vi.waitFor(() => {
      expect(readState(sandbox, "git", "signals")).toBe("TERM\n");
    }, WAITING);

    const waiting = {
      holder: readFileSync(path.join(lockOf(sandbox), "pid"), "utf-8"),
      running: child.exitCode === null && child.signalCode === null,
    };

    child.kill("SIGINT");

    const run = await finished;

    expect({
      ...run,
      waiting,
      added: existsSync(path.join(dir, "local")),
      held: heldBy(sandbox),
      locked: existsSync(lockOf(sandbox)),
    }).toStrictEqual({
      added: false,
      held: "../../pacca-cortex-api/dev",
      locked: false,
      status: 130,
      stderr: `${header("local")}${STOPPING}`,
      stdout: "",
      waiting: { holder: `${child.pid}\n`, running: true },
    });
  });

  it.each([
    { signal: "SIGINT", status: 130 },
    { signal: "SIGTERM", status: 143 },
  ] as const)(
    "on $signal, stops git, lets the lock go, exits $status, and leaves the link as it was",
    async ({ signal, status }) => {
      const { dir, sandbox } = bareWorkspaceLinkedToDev();

      const { child, finished } = startPacca(["link", "cortex-api", "local"], {
        sandbox,
        env: slowGit(),
      });

      await napping(sandbox, "git");
      child.kill(signal);

      const run = await finished;

      expect({
        ...run,
        added: existsSync(path.join(dir, "local")),
        held: heldBy(sandbox),
        locked: existsSync(lockOf(sandbox)),
        signals: readState(sandbox, "git", "signals"),
      }).toStrictEqual({
        status,
        added: false,
        held: "../../pacca-cortex-api/dev",
        locked: false,
        signals: "TERM\n",
        stderr: `${header("local")}${STOPPING}`,
        stdout: "",
      });
    }
  );
});
