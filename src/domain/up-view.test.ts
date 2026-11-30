import { describe, expect, it } from "vite-plus/test";

import { BranchSchema } from "./branch.ts";
import type { UpResult } from "./results.ts";
import { plainStyles } from "./styles.ts";
import { renderUp, renderUpFailed } from "./up-view.ts";

const RESULT: UpResult = {
  hints: [],
  left: [],
  missingEnvFiles: [],
  pages: [
    { label: "Cortex UI", service: "frontend", url: "http://localhost:3015" },
    {
      label: "Synapse API",
      service: "synapse_backend",
      url: "http://localhost:8002",
    },
  ],
  stopgaps: [],
  tookMs: 62_000,
};

const PACCA = { pacca: ["pacca"] };

const LEFT = {
  branch: "feature/y",
  cause: "uncommitted",
  message:
    "pacca-cortex-ui: has uncommitted changes, left on 'feature/y', not 'dev'",
  repo: "pacca-cortex-ui",
  target: BranchSchema.parse("dev"),
} as const;

describe(renderUp, () => {
  it("gives the time, each page at its address, and how to read logs and stop the stack", () => {
    expect(renderUp(RESULT, PACCA, plainStyles)).toBe(
      [
        "Stack is up (1m 02s)",
        "",
        "  Cortex UI    http://localhost:3015",
        "  Synapse API  http://localhost:8002",
        "",
        "  Logs   pacca logs <service>",
        "  Stop   pacca down",
        "",
      ].join("\n")
    );
  });

  it("carries -C in the commands when the workspace needs it, and leaves out the page table when no page answers", () => {
    expect(
      renderUp(
        { ...RESULT, pages: [] },
        { pacca: ["pacca", "-C", "/srv/my ws"] },
        plainStyles
      )
    ).toBe(
      [
        "Stack is up (1m 02s)",
        "",
        "  Logs   pacca -C '/srv/my ws' logs <service>",
        "  Stop   pacca -C '/srv/my ws' down",
        "",
      ].join("\n")
    );
  });

  it("lists each repository left alone, then the hints", () => {
    const shown = renderUp(
      {
        ...RESULT,
        hints: [
          {
            branch: "feature/x",
            checkedOut: ["pacca-cortex-api", "pacca-cortex-ui"],
            commands: [
              ["pacca", "link", "pacca-cortex-ui", "feature/x"],
              ["pacca", "up"],
            ],
            running: ["pacca-cortex-api"],
          },
        ],
        left: [LEFT],
      },
      PACCA,
      plainStyles
    );

    expect(shown).toContain(
      [
        "  Stop   pacca down",
        "",
        LEFT.message,
        "",
        "  feature/x has a worktree in pacca-cortex-api and pacca-cortex-ui,",
      ].join("\n")
    );
    expect(shown).toMatch(/ {4}pacca up\n$/u);
  });
});

describe(renderUpFailed, () => {
  it("lists only the repositories left alone", () => {
    expect(renderUpFailed({ ...RESULT, left: [LEFT] })).toBe(
      `\n${LEFT.message}\n`
    );
    expect(renderUpFailed(RESULT)).toBe("");
  });
});
