import { EXIT_STATUS_BY_STOP } from "./exit.ts";
import type { ExitStatus, StopCause } from "./exit.ts";

export const STOPPING =
  "Stopping git and docker. Press Ctrl-C again to exit at once.";

export type StopPlan =
  | {
      readonly kind: "wind-down";
      readonly say: string | null;
      readonly send: "SIGTERM" | null;
      readonly status: ExitStatus | "child's";
    }
  | { readonly kind: "exit-now"; readonly status: ExitStatus }
  | { readonly kind: "ignore" }
  | { readonly kind: "pass-on" };

/**
 * What pacca does when a signal arrives or stdout's reader goes away.
 *
 * `stopping` says whether an earlier one already started the stop.
 * `ownsTerminal` says whether a running child owns the terminal, as during
 * `pacca compose` and `logs --follow`. A Ctrl-C there reaches that child as
 * well as pacca, so pacca sends nothing of its own on SIGINT and exits with
 * the child's status.
 */
export const planStop = ({
  cause,
  ownsTerminal,
  stopping,
}: {
  readonly cause: StopCause;
  readonly ownsTerminal: boolean;
  readonly stopping: boolean;
}) => {
  const status = EXIT_STATUS_BY_STOP[cause];

  if (stopping) {
    if (cause === "stdout-closed") {
      return { kind: "ignore" } satisfies StopPlan;
    }

    if (ownsTerminal) {
      return (
        cause === "SIGTERM" ? { kind: "pass-on" } : { kind: "ignore" }
      ) satisfies StopPlan;
    }

    return { status, kind: "exit-now" } satisfies StopPlan;
  }

  if (cause === "stdout-closed") {
    return {
      status,
      kind: "wind-down",
      say: null,
      send: "SIGTERM",
    } satisfies StopPlan;
  }

  if (ownsTerminal) {
    return {
      kind: "wind-down",
      say: null,
      send: cause === "SIGTERM" ? "SIGTERM" : null,
      status: "child's",
    } satisfies StopPlan;
  }

  return {
    status,
    kind: "wind-down",
    say: STOPPING,
    send: "SIGTERM",
  } satisfies StopPlan;
};
