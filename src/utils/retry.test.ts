import { describe, expect, it } from "vite-plus/test";

import { retry } from "./retry.ts";
import type { Attempt } from "./retry.ts";

const answers = (...results: readonly Attempt<string, string>[]) => {
  const queue = [...results];
  let calls = 0;

  return {
    attempt: async () => {
      calls += 1;

      const next = queue.shift();

      if (next === undefined) {
        throw new Error("attempted once too often");
      }

      return await Promise.resolve(next);
    },
    calls: () => calls,
  };
};

const failed = (failure: string) => ({ failure, ok: false }) as const;

const worked = (value: string) => ({ ok: true, value }) as const;

const options = () => {
  const slept: number[] = [];
  const heard: (readonly [string, number])[] = [];

  return {
    heard,
    slept,
    delaysMs: [1000, 2000],
    onRetry: (failure: string, delayMs: number) => {
      heard.push([failure, delayMs]);
    },
    shouldRetry: (failure: string) => failure !== "refused",
    sleep: async (ms: number) => {
      slept.push(ms);
      await Promise.resolve();
    },
  };
};

describe(retry, () => {
  it("returns the first success without waiting", async () => {
    const tries = answers(worked("done"));
    const given = options();

    await expect(retry(tries.attempt, given)).resolves.toStrictEqual({
      ok: true,
      tries: 1,
      value: "done",
    });
    expect(given.slept).toStrictEqual([]);
  });

  it("waits 1 second and then 2 seconds, and tells of each retry", async () => {
    const tries = answers(failed("first"), failed("second"), worked("done"));
    const given = options();

    await expect(retry(tries.attempt, given)).resolves.toStrictEqual({
      ok: true,
      tries: 3,
      value: "done",
    });
    expect({ heard: given.heard, slept: given.slept }).toStrictEqual({
      heard: [
        ["first", 1000],
        ["second", 2000],
      ],
      slept: [1000, 2000],
    });
  });

  it("gives up after one more try than there are delays, with the last failure", async () => {
    const tries = answers(failed("one"), failed("two"), failed("three"));
    const given = options();

    await expect(retry(tries.attempt, given)).resolves.toStrictEqual({
      failure: "three",
      ok: false,
      tries: 3,
    });
    expect(tries.calls()).toBe(3);
  });

  it("does not try again after a failure that retrying cannot fix", async () => {
    const tries = answers(failed("first"), failed("refused"));
    const given = options();

    await expect(retry(tries.attempt, given)).resolves.toStrictEqual({
      failure: "refused",
      ok: false,
      tries: 2,
    });
    expect(given.slept).toStrictEqual([1000]);
  });
});
