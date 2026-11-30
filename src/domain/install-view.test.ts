import { describe, expect, it } from "vite-plus/test";

import {
  durationOf,
  installRowLine,
  nodeNote,
  removeRowLine,
} from "./install-view.ts";
import type { InstallEntry } from "./results.ts";
import { plainStyles } from "./styles.ts";
import type { Styles } from "./styles.ts";

const tagged: Styles = {
  bold: (text) => `<b>${text}</b>`,
  dim: (text) => `<dim>${text}</dim>`,
  green: (text) => `<green>${text}</green>`,
  magenta: (text) => `<magenta>${text}</magenta>`,
  red: (text) => `<red>${text}</red>`,
  teal: (text) => `<teal>${text}</teal>`,
  yellow: (text) => `<yellow>${text}</yellow>`,
};

const REPO = "pacca-cortex-api";

const NPM = { kind: "node", tool: "npm" } as const;

const UV = { kind: "python", tool: "uv" } as const;

describe(durationOf, () => {
  it.each([
    { ms: 0, shown: "0.0s" },
    { ms: 4200, shown: "4.2s" },
    { ms: 9949, shown: "9.9s" },
    { ms: 9950, shown: "10s" },
    { ms: 41_000, shown: "41s" },
    { ms: 59_499, shown: "59s" },
    { ms: 59_500, shown: "1m 0s" },
    { ms: 125_000, shown: "2m 5s" },
  ])("shows $ms ms as $shown", ({ ms, shown }) => {
    expect(durationOf(ms)).toBe(shown);
  });
});

describe(installRowLine, () => {
  it.each([
    {
      entry: { ...NPM, ms: null, outcome: "current", reason: null },
      text: "Node packages up to date",
    },
    {
      entry: { ...UV, ms: 4200, outcome: "installed", reason: null },
      text: "Python packages installed  4.2s",
    },
    {
      entry: {
        ...NPM,
        ms: null,
        outcome: "failed",
        reason: "`npm ci` exited with status 1",
      },
      text: "<red>Node packages failed: `npm ci` exited with status 1</red>",
    },
    {
      entry: {
        ...UV,
        ms: null,
        outcome: "kept",
        reason: ".venv was not made by pacca, so it is left alone",
      },
      text: "<yellow>Python packages kept: .venv was not made by pacca, so it is left alone</yellow>",
    },
    {
      entry: {
        ...UV,
        ms: null,
        outcome: "toolMissing",
        reason: "uv is not on PATH",
      },
      text: "<yellow>Python packages not installed: uv is not on PATH</yellow>",
    },
  ] satisfies { entry: InstallEntry; text: string }[])(
    "words an install that came to $entry.outcome",
    ({ entry, text }) => {
      expect(
        installRowLine({ installs: [entry], repo: REPO }, 16, tagged)
      ).toBe(`${REPO}  ${text}\n`);
    }
  );

  it("pads the repository to the width, and joins a repository's installs with a semicolon", () => {
    expect(
      installRowLine(
        {
          installs: [
            { ...NPM, ms: 41_000, outcome: "installed", reason: null },
            { ...UV, ms: null, outcome: "current", reason: null },
          ],
          repo: REPO,
        },
        20,
        plainStyles
      )
    ).toBe(
      `${REPO}      Node packages installed  41s; Python packages up to date\n`
    );
  });

  it("says a repository that declares nothing has nothing to install", () => {
    expect(installRowLine({ installs: [], repo: REPO }, 16, plainStyles)).toBe(
      `${REPO}  nothing to install\n`
    );
  });
});

describe(removeRowLine, () => {
  it.each([
    {
      kept: [],
      removed: ["node_modules", ".venv"],
      text: "removed node_modules and .venv",
    },
    {
      kept: [".venv"],
      removed: ["node_modules"],
      text: "removed node_modules; <yellow>.venv: not made by pacca, left alone</yellow>",
    },
    { kept: [], removed: [], text: "nothing pacca installed is here" },
  ] as const)(
    "words what --remove did as '$text'",
    ({ kept, removed, text }) => {
      expect(removeRowLine({ kept, removed, repo: REPO }, 18, tagged)).toBe(
        `${REPO}    ${text}\n`
      );
    }
  );
});

describe(nodeNote, () => {
  it("names the repository, the image's Node, and the Node on PATH", () => {
    expect(nodeNote({ host: 26, image: 22, repo: "pacca-synapse-ui" })).toBe(
      "pacca-synapse-ui's image runs Node 22, but the node on PATH is Node 26, so packages built here may not match the image"
    );
  });
});
