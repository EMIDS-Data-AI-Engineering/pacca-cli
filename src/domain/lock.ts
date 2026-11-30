export const STALE_AFTER_MS = 10_000;

export type LockSight =
  | { readonly kind: "none" }
  | { readonly kind: "not-directory" }
  | {
      readonly ageMs: number;
      readonly kind: "directory";
      readonly pidText: string | null;
    };

const DIGITS = /^\d+$/u;

const pidOf = (text: string | null) => {
  const trimmed = text?.trim() ?? "";
  const pid = Number(trimmed);

  return DIGITS.test(trimmed) && Number.isSafeInteger(pid) && pid > 0
    ? pid
    : null;
};

export const judgeLock = (
  sight: LockSight,
  isAlive: (pid: number) => boolean
) => {
  if (sight.kind !== "directory") {
    return sight.kind === "none"
      ? ({ kind: "free" } as const)
      : ({ kind: "not-directory" } as const);
  }

  const pid = pidOf(sight.pidText);

  if (pid === null) {
    return sight.ageMs > STALE_AFTER_MS
      ? ({ kind: "abandoned" } as const)
      : ({ kind: "starting" } as const);
  }

  return isAlive(pid)
    ? ({ pid, kind: "held" } as const)
    : ({ pid, kind: "dead" } as const);
};

export type LockState = ReturnType<typeof judgeLock>;

export type StaleLock = Extract<LockState, { kind: "abandoned" | "dead" }>;

export const isStale = (state: LockState): state is StaleLock =>
  state.kind === "dead" || state.kind === "abandoned";

export const clearedText = (cleared: StaleLock) =>
  cleared.kind === "dead"
    ? `cleared the workspace lock left by pid ${cleared.pid}, which is no longer running`
    : `cleared a workspace lock with no pid that was more than ${STALE_AFTER_MS / 1000} seconds old`;
