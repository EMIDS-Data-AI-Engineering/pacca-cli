import { describe, expect, it } from "vite-plus/test";

import {
  missingPageNotes,
  PAGE_WAIT_MS,
  pagesOf,
  waitForPage,
} from "./pages.ts";
import { parseStack } from "./stack.ts";

const published = (...ports: readonly string[]) => ({
  ports: ports.map((port) => ({ published: port, target: 80 })),
});

describe(pagesOf, () => {
  it("gives each page in the page table's order, at the first port its service publishes", () => {
    const parsed = parseStack(
      JSON.stringify({
        services: {
          backend: published("8080"),
          frontend: published("3015"),
          mail: published("1080", "1025"),
          postgres: published("5454"),
          synapse: published("3003"),
          synapse_backend: published("8002"),
        },
      })
    );

    expect(parsed.ok && pagesOf(parsed.stack)).toStrictEqual([
      { label: "Cortex UI", service: "frontend", url: "http://localhost:3015" },
      {
        label: "Synapse UI",
        service: "synapse",
        url: "http://localhost:3003",
      },
      {
        label: "Cortex API",
        service: "backend",
        url: "http://localhost:8080",
      },
      {
        label: "Synapse API",
        service: "synapse_backend",
        url: "http://localhost:8002",
      },
      { label: "Mail (dev)", service: "mail", url: "http://localhost:1080" },
    ]);
  });

  it("leaves out a page whose service the config lacks, and one whose service publishes no usable port", () => {
    const parsed = parseStack(
      JSON.stringify({
        services: {
          backend: published("8000-8010", "8080"),
          frontend: published(""),
        },
      })
    );

    expect(parsed.ok && pagesOf(parsed.stack)).toStrictEqual([
      {
        label: "Cortex API",
        service: "backend",
        url: "http://localhost:8080",
      },
    ]);
  });
});

describe(missingPageNotes, () => {
  it("names each page whose service the config lacks, and asks for the page table to be updated", () => {
    const parsed = parseStack(
      JSON.stringify({
        services: {
          backend: published("8080"),
          frontend: published(""),
          synapse: published("3003"),
          synapse_backend: published("8002"),
        },
      })
    );

    expect(parsed.ok && missingPageNotes(parsed.stack)).toStrictEqual([
      "the compose file has no service mail, so nothing checks that Mail (dev) answers. Update the page table in pacca",
    ]);
  });
});

const askedUntil = (answersOn: number | null) => {
  const sleeps: number[] = [];
  let asks = 0;

  return {
    sleeps,
    asks: () => asks,
    ask: async () => {
      asks += 1;

      return await Promise.resolve(asks === answersOn);
    },
    sleep: async (ms: number) => {
      sleeps.push(ms);
      await Promise.resolve();
    },
  };
};

describe(waitForPage, () => {
  it("asks once a second until the page answers", async () => {
    const asked = askedUntil(3);

    await expect(waitForPage(asked.ask, asked.sleep)).resolves.toBeTruthy();
    expect(asked.asks()).toBe(3);
    expect(asked.sleeps).toStrictEqual([PAGE_WAIT_MS, PAGE_WAIT_MS]);
  });

  it("gives up after 20 asks, a second apart, when the page never answers", async () => {
    const asked = askedUntil(null);

    await expect(waitForPage(asked.ask, asked.sleep)).resolves.toBeFalsy();
    expect(asked.asks()).toBe(20);
    expect(asked.sleeps).toStrictEqual(Array.from({ length: 19 }, () => 1000));
  });

  it("does not wait when the page answers at once", async () => {
    const asked = askedUntil(1);

    await expect(waitForPage(asked.ask, asked.sleep)).resolves.toBeTruthy();
    expect(asked.sleeps).toStrictEqual([]);
  });
});
