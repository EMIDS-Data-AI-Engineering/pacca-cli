import type { Branch } from "./branch.ts";
import type { Hint, RepoStatus, Worktree } from "./results.ts";

const byCodeUnit = (a: string, b: string) => Number(a > b) - Number(a < b);

const countedBranches = ({ layout, others, running }: RepoStatus) => {
  const worktrees: readonly (Worktree | null)[] =
    layout === "bare" ? [running, ...others] : [running];

  return new Set(
    worktrees.flatMap((worktree) =>
      worktree === null || worktree.state === "gone" || worktree.branch === null
        ? []
        : [worktree.branch]
    )
  );
};

export const halfRunning = ({
  branch,
  fallback,
  repos,
  workspaceFlag,
}: {
  readonly branch: Branch;
  readonly fallback: Branch;
  readonly repos: readonly RepoStatus[];
  readonly workspaceFlag: string | null;
}) => {
  const counted = repos.map((repo) => ({
    branches: countedBranches(repo),
    name: repo.repo,
    runs: repo.running?.branch ?? null,
  }));

  const names = [...new Set(counted.flatMap(({ branches }) => [...branches]))]
    .filter((name) => name !== branch && name !== fallback)
    .toSorted(byCodeUnit);

  const pacca = [
    "pacca",
    ...(workspaceFlag === null ? [] : ["-C", workspaceFlag]),
  ];

  return names.flatMap((name) => {
    const checkedOut = counted.filter(({ branches }) => branches.has(name));
    const running = checkedOut.filter(({ runs }) => runs === name);
    const idle = checkedOut.filter(({ runs }) => runs !== name);

    if (running.length === 0 || idle.length === 0) {
      return [];
    }

    return [
      {
        branch: name,
        checkedOut: checkedOut.map((repo) => repo.name),
        running: running.map((repo) => repo.name),
        commands: [
          ...idle.map((repo) => [...pacca, "link", repo.name, name]),
          [...pacca, "up"],
        ],
      } satisfies Hint,
    ];
  });
};
