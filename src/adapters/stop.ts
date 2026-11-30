import { promisify } from "node:util";

import { EXIT_STATUS_BY_STOP } from "../domain/exit.ts";
import type { StopCause } from "../domain/exit.ts";
import { planStop } from "../domain/stop.ts";
import type { StopPlan } from "../domain/stop.ts";
import type { Children } from "./run.ts";

type Writer = Pick<NodeJS.WritableStream, "write">;

const flush = async (stream: Writer) => {
  await promisify((done: (error?: Error | null) => void) => {
    stream.write("", done);
  })();
};

/**
 * Carries out the stop that `planStop` decides on each signal and when
 * stdout's reader goes away: it says so, signals the children, waits for
 * them, releases the lock it holds, and exits.
 */
export const createStopper = ({
  children,
  exit,
  stderr,
  stdout,
}: {
  readonly children: Pick<
    Children,
    "idle" | "isStopped" | "ownsTerminal" | "send" | "stop"
  >;
  readonly exit: (status: number) => void;
  readonly stderr: Writer;
  readonly stdout: Writer;
}) => {
  let lock: { readonly release: () => void } | null = null;

  const windDown = async (
    plan: Extract<StopPlan, { kind: "wind-down" }>,
    cause: StopCause
  ) => {
    children.stop();

    if (plan.say !== null) {
      stderr.write(`${plan.say}\n`);
    }

    if (plan.send !== null) {
      children.send(plan.send);
    }

    const terminalStatus = await children.idle();

    lock?.release();
    await Promise.allSettled([flush(stdout), flush(stderr)]);
    exit(
      plan.status === "child's"
        ? (terminalStatus ?? EXIT_STATUS_BY_STOP[cause])
        : plan.status
    );
  };

  return {
    hold: (held: { readonly release: () => void }) => {
      lock = held;
    },
    stop: (cause: StopCause) => {
      const plan = planStop({
        cause,
        ownsTerminal: children.ownsTerminal(),
        stopping: children.isStopped(),
      });

      if (plan.kind === "pass-on") {
        children.send("SIGTERM");
      } else if (plan.kind === "exit-now") {
        children.send("SIGKILL");
        lock?.release();
        exit(plan.status);
      } else if (plan.kind === "wind-down") {
        void windDown(plan, cause);
      }
    },
  };
};

export type Stopper = ReturnType<typeof createStopper>;
