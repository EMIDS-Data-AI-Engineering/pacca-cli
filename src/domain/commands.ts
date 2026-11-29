import type { ProblemCode } from "./problems.ts";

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

interface Needs {
  readonly runsDespite: readonly Extract<
    ProblemCode,
    "PACCA_INVALID_CONFIG" | "PACCA_INVALID_SETTING"
  >[];
}

const STOPS: Needs = { runsDespite: [] };

const RUNS: Needs = {
  runsDespite: ["PACCA_INVALID_CONFIG", "PACCA_INVALID_SETTING"],
};

export const NEEDS = {
  compose: STOPS,
  doctor: RUNS,
  down: STOPS,
  install: STOPS,
  link: STOPS,
  logs: STOPS,
  migrate: STOPS,
  ps: STOPS,
  setup: { runsDespite: ["PACCA_INVALID_CONFIG"] },
  "setup --remove": RUNS,
  status: STOPS,
  sync: STOPS,
  up: STOPS,
  "up --sync": STOPS,
} as const satisfies Record<Variant, Needs>;
