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

export type Variant =
  | CommandName
  | "install --remove"
  | "setup --remove"
  | "up --sync";

export type Tolerable = Extract<
  ProblemCode,
  "PACCA_INVALID_CONFIG" | "PACCA_INVALID_SETTING"
>;

export type LockNeed = "by-subcommand" | "none" | "takes";

interface Needs {
  readonly lock: LockNeed;
  readonly runsDespite: readonly Tolerable[];
  readonly workspace: WorkspaceNeed;
}

const READS: Needs = { lock: "none", runsDespite: [], workspace: "needs" };

const CHANGES: Needs = { lock: "takes", runsDespite: [], workspace: "needs" };

const CHANGES_OR_MAKES: Needs = {
  lock: "takes",
  runsDespite: [],
  workspace: "may-make",
};

const ANYWHERE: Needs = {
  lock: "none",
  runsDespite: ["PACCA_INVALID_CONFIG", "PACCA_INVALID_SETTING"],
  workspace: "none",
};

export const NEEDS = {
  compose: { ...CHANGES, lock: "by-subcommand" },
  doctor: ANYWHERE,
  down: CHANGES,
  install: CHANGES,
  "install --remove": CHANGES,
  link: CHANGES,
  logs: READS,
  migrate: CHANGES,
  ps: READS,
  setup: {
    lock: "none",
    runsDespite: ["PACCA_INVALID_CONFIG"],
    workspace: "needs",
  },
  "setup --remove": ANYWHERE,
  status: READS,
  sync: CHANGES_OR_MAKES,
  up: CHANGES,
  "up --sync": CHANGES_OR_MAKES,
} as const satisfies Record<Variant, Needs>;
