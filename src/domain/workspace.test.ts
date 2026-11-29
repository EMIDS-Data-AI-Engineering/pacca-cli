import { describe, expect, it } from "vite-plus/test";

import type { WorkspaceChoice, WorkspaceNeed } from "./workspace.ts";
import { workspaceProblems } from "./workspace.ts";

const CHOICES = {
  "a missing directory from -C": { dir: "/d", from: "flag", state: "missing" },
  "a missing directory from PACCA_WORKSPACE": {
    dir: "/d",
    from: "variable",
    state: "missing",
  },
  "a non-workspace from -C": { dir: "/d", from: "flag", state: "other" },
  "a non-workspace from the saved config": {
    dir: "/d",
    from: "saved",
    state: "other",
  },
  "an enclosing workspace": {
    dir: "/d",
    from: "enclosing",
    state: "workspace",
  },
  "a workspace from the saved config": {
    dir: "/d",
    from: "saved",
    state: "workspace",
  },
  nothing: null,
} as const satisfies Record<string, WorkspaceChoice | null>;

const metWith = (need: WorkspaceNeed) =>
  Object.entries(CHOICES).flatMap(([name, chosen]) =>
    workspaceProblems(need, { chosen, cwd: "/home/u" }).length === 0
      ? [name]
      : []
  );

describe(workspaceProblems, () => {
  it("asks nothing of a command that needs no workspace", () => {
    expect(metWith("none")).toStrictEqual(Object.keys(CHOICES));
  });

  it("asks a command that needs a workspace for one", () => {
    expect(metWith("needs")).toStrictEqual([
      "an enclosing workspace",
      "a workspace from the saved config",
    ]);
  });

  it("lets a command make one only in a directory named by -C or PACCA_WORKSPACE", () => {
    expect(metWith("may-make")).toStrictEqual([
      "a missing directory from -C",
      "a missing directory from PACCA_WORKSPACE",
      "a non-workspace from -C",
      "an enclosing workspace",
      "a workspace from the saved config",
    ]);
  });
});
