export const EXIT_STATUSES = [
  {
    meaning: "The command did what was asked. An empty result is still 0.",
    status: 0,
  },
  { meaning: "The command failed.", status: 1 },
  {
    meaning: "The command line or a setting is wrong. Nothing was changed.",
    status: 2,
  },
  {
    meaning: "Another pacca run holds the workspace lock. Retry later.",
    status: 75,
  },
  { meaning: "Interrupted by SIGINT.", status: 130 },
  { meaning: "stdout was closed by its reader.", status: 141 },
  { meaning: "Stopped by SIGTERM.", status: 143 },
] as const;

export type ExitStatus = (typeof EXIT_STATUSES)[number]["status"];

export type StopSignal = "SIGINT" | "SIGTERM";

export type StopCause = StopSignal | "stdout-closed";

export const EXIT_STATUS_BY_STOP = {
  SIGINT: 130,
  SIGTERM: 143,
  "stdout-closed": 141,
} as const satisfies Record<StopCause, ExitStatus>;
