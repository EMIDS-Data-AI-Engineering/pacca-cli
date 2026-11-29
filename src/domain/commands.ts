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
  readonly runsWithInvalidSettings: boolean;
}

const STOPS: Needs = { runsWithInvalidSettings: false };

const RUNS: Needs = { runsWithInvalidSettings: true };

export const NEEDS = {
  compose: STOPS,
  doctor: RUNS,
  down: STOPS,
  install: STOPS,
  link: STOPS,
  logs: STOPS,
  migrate: STOPS,
  ps: STOPS,
  setup: STOPS,
  "setup --remove": RUNS,
  status: STOPS,
  sync: STOPS,
  up: STOPS,
  "up --sync": STOPS,
} as const satisfies Record<Variant, Needs>;
