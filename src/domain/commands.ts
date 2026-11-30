import type { ProblemCode } from "./problems.ts";
import type { WorkspaceNeed } from "./workspace.ts";

export const COMMAND_NAMES = [
  "status",
  "ps",
  "logs",
  "doctor",
  "up",
  "sync",
  "link",
  "install",
  "migrate",
  "down",
  "setup",
  "compose",
] as const;

export type CommandName = (typeof COMMAND_NAMES)[number];

export type Variant = CommandName | "setup --remove" | "up --sync";

export type Tolerable = Extract<
  ProblemCode,
  "PACCA_INVALID_CONFIG" | "PACCA_INVALID_SETTING"
>;

interface Needs {
  readonly runsDespite: readonly Tolerable[];
  readonly workspace: WorkspaceNeed;
}

const IN_WORKSPACE: Needs = { runsDespite: [], workspace: "needs" };

const MAKES_WORKSPACE: Needs = { runsDespite: [], workspace: "may-make" };

const ANYWHERE: Needs = {
  runsDespite: ["PACCA_INVALID_CONFIG", "PACCA_INVALID_SETTING"],
  workspace: "none",
};

export const NEEDS = {
  compose: IN_WORKSPACE,
  doctor: ANYWHERE,
  down: IN_WORKSPACE,
  install: IN_WORKSPACE,
  link: IN_WORKSPACE,
  logs: IN_WORKSPACE,
  migrate: IN_WORKSPACE,
  ps: IN_WORKSPACE,
  setup: { runsDespite: ["PACCA_INVALID_CONFIG"], workspace: "needs" },
  "setup --remove": ANYWHERE,
  status: IN_WORKSPACE,
  sync: MAKES_WORKSPACE,
  up: IN_WORKSPACE,
  "up --sync": MAKES_WORKSPACE,
} as const satisfies Record<Variant, Needs>;
