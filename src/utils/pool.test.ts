import { setImmediate, setTimeout as sleep } from "node:timers/promises";

import { describe, expect, it } from "vite-plus/test";

import { mapInPool } from "./pool.ts";

describe(mapInPool, () => {
  it("gives each item's value in the items' order, whatever order they finish in", async () => {
    const delays = [30, 0, 20, 10];

    await expect(
      mapInPool(delays, 2, async (delay) => {
        await sleep(delay);

        return delay * 2;
      })
    ).resolves.toStrictEqual([60, 0, 40, 20]);
  });

  it("runs no more items at once than the pool's size", async () => {
    let running = 0;
    let most = 0;

    await mapInPool([1, 2, 3, 4, 5], 2, async () => {
      running += 1;
      most = Math.max(most, running);
      await sleep(1);
      running -= 1;
    });

    expect(most).toBe(2);
  });

  it("takes no item after one fails, and rejects with its error once the items in flight are done", async () => {
    const events: string[] = [];

    const pooled = mapInPool([0, 1, 2, 3], 2, async (item) => {
      events.push(`start ${item}`);

      if (item === 0) {
        throw new Error("item 0 failed");
      }

      await setImmediate();
      events.push(`end ${item}`);
    });

    await expect(pooled).rejects.toThrow("item 0 failed");
    events.push("rejected");

    expect(events).toStrictEqual(["start 0", "start 1", "end 1", "rejected"]);
  });

  it("rejects with the error of the item that failed first", async () => {
    const pooled = mapInPool([0, 1], 2, async (item) => {
      if (item === 0) {
        await setImmediate();
      }

      throw new Error(`item ${item} failed`);
    });

    await expect(pooled).rejects.toThrow("item 1 failed");
  });

  it("takes each item once when the pool is larger than the list", async () => {
    const seen: number[] = [];

    await mapInPool([1, 2, 3], 8, async (item) => {
      seen.push(item);

      return await Promise.resolve(item);
    });

    expect(seen.toSorted((a, b) => a - b)).toStrictEqual([1, 2, 3]);
  });

  it("gives an empty list for no items", async () => {
    await expect(
      mapInPool([], 8, async () => await Promise.resolve(1))
    ).resolves.toStrictEqual([]);
  });
});
