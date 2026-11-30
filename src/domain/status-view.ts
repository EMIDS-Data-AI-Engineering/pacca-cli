import { listOf, plural, shellCommand } from "./format.ts";
import type {
  Checkout,
  Hint,
  RepoStatus,
  StatusResult,
  Worktree,
} from "./results.ts";
import type { Styles } from "./styles.ts";

interface Cell {
  readonly plain: string;
  readonly shown: string;
}

const cell = (plain: string, shown = plain) =>
  ({ plain, shown }) satisfies Cell;

const EMPTY = cell("");

const GAP = "  ";

const OTHER_MARK = "  ○";

const isOutsideRepo = (dir: string) => dir === ".." || dir.startsWith("../");

const dirOf = (dir: string, branch: string | null) =>
  dir === "" || dir === branch?.replaceAll("/", "_")
    ? EMPTY
    : cell(`in ${dir}/`);

const countsOf = ({ ahead, behind }: Checkout, styles: Styles) => {
  const counts = [
    ...(ahead !== null && ahead > 0 ? [cell(`↑${ahead}`)] : []),
    ...(behind !== null && behind > 0
      ? [cell(`↓${behind}`, styles.yellow(`↓${behind}`))]
      : []),
  ];

  return cell(
    counts.map(({ plain }) => plain).join(" "),
    counts.map(({ shown }) => shown).join(" ")
  );
};

const rowsOf = (status: RepoStatus, defaultBranch: string, styles: Styles) => {
  const branchOf = (branch: string | null) => {
    if (branch === null) {
      return cell("(detached)");
    }

    return branch === defaultBranch
      ? cell(branch)
      : cell(branch, styles.magenta(branch));
  };

  const worktreeCells = (worktree: Worktree) =>
    worktree.state === "gone"
      ? [
          branchOf(worktree.branch),
          EMPTY,
          cell("gone", styles.red("gone")),
          EMPTY,
        ]
      : [
          branchOf(worktree.branch),
          cell(worktree.sha ?? ""),
          worktree.state === "dirty"
            ? cell("dirty", styles.yellow("dirty"))
            : cell(worktree.state),
          countsOf(worktree, styles),
        ];

  const running =
    status.running === null
      ? [
          cell(status.repo),
          cell("missing", styles.red("missing")),
          EMPTY,
          EMPTY,
          EMPTY,
          status.link === null ? EMPTY : cell(`→ ${status.link}`),
        ]
      : [
          cell(status.repo),
          ...worktreeCells(status.running),
          isOutsideRepo(status.running.dir)
            ? cell(`→ ${status.link}`)
            : dirOf(status.running.dir, status.running.branch),
        ];

  return [
    { cells: running, dim: false },
    ...status.others.map((worktree) => ({
      cells: [
        cell(OTHER_MARK),
        ...worktreeCells(worktree),
        dirOf(worktree.dir, worktree.branch),
      ],
      dim: true,
    })),
  ];
};

const lines = (texts: readonly string[]) =>
  texts.map((text) => `${text}\n`).join("");

export const renderStatusRows = (
  { branch, repos }: Pick<StatusResult, "branch" | "repos">,
  styles: Styles
) => {
  const rows = repos.flatMap((repo) => rowsOf(repo, branch, styles));

  const columns = Math.max(0, ...rows.map(({ cells }) => cells.length));

  const widths = Array.from({ length: columns }, (_, index) =>
    Math.max(0, ...rows.map(({ cells }) => cells[index]?.plain.length ?? 0))
  );

  return lines(
    rows.map(({ cells, dim }) => {
      const line = cells
        .map(
          ({ plain, shown }, index) =>
            `${shown}${" ".repeat((widths[index] ?? 0) - plain.length)}`
        )
        .join(GAP)
        .trimEnd();

      return dim ? styles.dim(line) : line;
    })
  );
};

const summaryOf = ({ branch, repos }: StatusResult) => {
  const running = repos.flatMap(({ repo, running: checkout }) =>
    checkout === null ? [] : [{ checkout, repo }]
  );

  const dirty = running.filter(({ checkout }) => checkout.state === "dirty");
  const clean = running.length - dirty.length;
  const missing = repos.length - running.length;
  const total = plural(repos.length, "repository", "repositories");

  const counts = [
    { count: clean, word: "clean" },
    { count: dirty.length, word: "dirty" },
    { count: missing, word: "missing" },
  ].flatMap(({ count, word }) => (count === 0 ? [] : [`${count} ${word}`]));

  const elsewhere = running.filter(
    ({ checkout }) => checkout.branch !== null && checkout.branch !== branch
  ).length;

  const withOthers = repos.filter(({ others }) => others.length > 0).length;

  const behind = running.flatMap(({ checkout, repo }) =>
    checkout.behind !== null && checkout.behind > 0
      ? [{ count: checkout.behind, repo }]
      : []
  );

  const [onlyBehind] = behind;

  return [
    [
      clean === repos.length && repos.length > 1
        ? `${total}, all clean.`
        : `${total}: ${listOf(counts)}.`,
      ...(elsewhere === 0
        ? []
        : [
            `${elsewhere} ${elsewhere === 1 ? "runs" : "run"} a branch other than '${branch}'.`,
          ]),
    ].join(" "),
    ...(withOthers === 0
      ? []
      : [
          `${withOthers} ${withOthers === 1 ? "has" : "have"} worktrees the stack is not running (○).`,
        ]),
    ...(behind.length === 1 && onlyBehind !== undefined
      ? [
          `${onlyBehind.repo} is ${plural(onlyBehind.count, "commit", "commits")} behind origin (as of the last fetch).`,
        ]
      : []),
    ...(behind.length > 1
      ? [
          `${behind.length} are behind origin (as of the last fetch): ${listOf(behind.map(({ repo }) => repo))}.`,
        ]
      : []),
  ];
};

export const renderHints = (hints: readonly Hint[], styles: Styles) =>
  hints
    .map(({ branch, checkedOut, commands, running }) =>
      lines([
        `  ${styles.magenta(branch)} has a worktree in ${listOf(checkedOut)},`,
        `  but the stack runs it only in ${listOf(running)}. To run it in ${checkedOut.length === 2 ? "both" : "all of them"}:`,
        ...commands.map(
          (command) => `    ${styles.bold(shellCommand(command))}`
        ),
      ])
    )
    .join("\n");

export const renderStatus = (result: StatusResult, styles: Styles) =>
  [
    renderStatusRows(result, styles),
    lines(summaryOf(result)),
    ...(result.hints.length === 0 ? [] : [renderHints(result.hints, styles)]),
  ].join("\n");
