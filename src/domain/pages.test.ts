import { describe, expect, it } from "vite-plus/test";

import { pagesOf } from "./pages.ts";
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
