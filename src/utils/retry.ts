export type Attempt<Value, Failure> =
  | { readonly ok: true; readonly value: Value }
  | { readonly failure: Failure; readonly ok: false };

/**
 * Runs `attempt` until it succeeds, waiting each of `delaysMs` in turn before
 * the next try, so that there are at most one more tries than delays. A
 * failure that `shouldRetry` refuses ends the tries at once. `onRetry`, when
 * given, hears each failure that will be tried again, with the wait before
 * the next try.
 */
export const retry = async <Value, Failure>(
  attempt: () => Promise<Attempt<Value, Failure>>,
  {
    delaysMs,
    onRetry,
    shouldRetry,
    sleep,
  }: {
    readonly delaysMs: readonly number[];
    readonly onRetry?: (failure: Failure, delayMs: number) => void;
    readonly shouldRetry: (failure: Failure) => boolean;
    readonly sleep: (ms: number) => Promise<void>;
  }
) => {
  const tryFrom: (
    tries: number
  ) => Promise<Attempt<Value, Failure> & { readonly tries: number }> = async (
    tries
  ) => {
    const result = await attempt();
    const delayMs = delaysMs[tries - 1];

    if (result.ok || delayMs === undefined || !shouldRetry(result.failure)) {
      return { ...result, tries };
    }

    onRetry?.(result.failure, delayMs);
    await sleep(delayMs);

    return await tryFrom(tries + 1);
  };

  return await tryFrom(1);
};
