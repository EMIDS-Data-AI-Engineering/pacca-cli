export type WorkspaceSource = "enclosing" | "flag" | "saved" | "variable";

export type WorkspaceState = "missing" | "other" | "workspace";

export const WORKSPACE_SOURCE = {
  enclosing: "the current directory or above",
  flag: "-C",
  saved: "the saved config",
  variable: "PACCA_WORKSPACE",
} as const satisfies Record<WorkspaceSource, string>;

export interface WorkspaceChoice {
  readonly dir: string;
  readonly from: WorkspaceSource;
  readonly state: WorkspaceState;
}

export interface WorkspaceLookup {
  readonly chosen: WorkspaceChoice | null;
  readonly cwd: string;
}

export type WorkspaceNeed = "may-make" | "needs" | "none";

const NAMED: ReadonlySet<WorkspaceSource> = new Set(["flag", "variable"]);

const isMet = (need: WorkspaceNeed, chosen: WorkspaceChoice | null) => {
  if (need === "none" || chosen?.state === "workspace") {
    return true;
  }

  return need === "may-make" && chosen !== null && NAMED.has(chosen.from);
};

export const workspaceProblems = (
  need: WorkspaceNeed,
  { chosen, cwd }: WorkspaceLookup
) =>
  isMet(need, chosen)
    ? []
    : [
        {
          chosen,
          cwd,
          code: "PACCA_NO_WORKSPACE",
          mayMake: need === "may-make",
        } as const,
      ];

export const workspaceDir = ({ chosen }: WorkspaceLookup) => {
  if (chosen?.state !== "workspace") {
    throw new Error("a command that needs a workspace ran without one");
  }

  return chosen.dir;
};
