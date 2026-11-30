import { describe, expect, it } from "vite-plus/test";

import {
  missingTools,
  outputStateOf,
  plannedFor,
  stampText,
} from "./install.ts";
import type { OutputSight, OutputState } from "./install.ts";
import type { Recipe } from "./recipes.ts";

const FINGERPRINT = "a".repeat(64);

const NODE = {
  dir: "node_modules",
  inputs: [],
  kind: "node",
  steps: [],
  tool: "npm",
} satisfies Recipe;

const PYTHON = {
  dir: ".venv",
  inputs: [],
  kind: "python",
  steps: [],
  tool: "uv",
} satisfies Recipe;

const present = (stamp: string | null) =>
  ({ stamp, kind: "present" }) satisfies OutputSight;

describe(stampText, () => {
  it("writes the stamp as one line of JSON", () => {
    expect(stampText(FINGERPRINT, false)).toBe(
      `{"complete":false,"fingerprint":"${FINGERPRINT}"}\n`
    );
  });
});

describe(outputStateOf, () => {
  it.each([
    { sight: { kind: "absent" }, state: "absent", what: "no directory" },
    { sight: { kind: "empty" }, state: "absent", what: "an empty directory" },
    {
      sight: present(null),
      state: "foreign",
      what: "a directory with no stamp",
    },
    {
      sight: present(stampText(FINGERPRINT, true)),
      state: "current",
      what: "a complete stamp of these inputs",
    },
    {
      sight: present(stampText("b".repeat(64), true)),
      state: "stale",
      what: "a complete stamp of other inputs",
    },
    {
      sight: present(stampText(FINGERPRINT, false)),
      state: "stale",
      what: "a stamp that was never completed",
    },
    { sight: present("{"), state: "stale", what: "a stamp that is not JSON" },
    {
      sight: present(
        `{"complete":true,"fingerprint":"${FINGERPRINT}","extra":1}`
      ),
      state: "stale",
      what: "a stamp with a field pacca does not write",
    },
    {
      sight: present(`{"complete":"yes","fingerprint":"${FINGERPRINT}"}`),
      state: "stale",
      what: "a stamp whose fields have the wrong types",
    },
  ] satisfies { sight: OutputSight; state: OutputState; what: string }[])(
    "calls $what $state",
    ({ sight, state }) => {
      expect(outputStateOf(sight, FINGERPRINT)).toBe(state);
    }
  );
});

describe(plannedFor, () => {
  it.each([
    { planned: "due", recipe: NODE, state: "absent" },
    { planned: "current", recipe: NODE, state: "current" },
    { planned: "due", recipe: NODE, state: "stale" },
    { planned: "due", recipe: NODE, state: "foreign" },
    { planned: "due", recipe: PYTHON, state: "absent" },
    { planned: "current", recipe: PYTHON, state: "current" },
    { planned: "due", recipe: PYTHON, state: "stale" },
    { planned: "kept", recipe: PYTHON, state: "foreign" },
  ] as const)(
    "plans a $recipe.kind install whose output is $state as $planned",
    ({ planned, recipe, state }) => {
      expect(plannedFor(recipe, state)).toBe(planned);
    }
  );
});

describe(missingTools, () => {
  it("names each missing tool once, with each repository that needs it once, in the order they came", () => {
    expect([
      ...missingTools(
        [
          { repo: "pacca-cortex-api", tool: "uv" },
          { repo: "pacca-cortex-ui", tool: "npm" },
          { repo: "pacca-synapse-ui", tool: "pnpm" },
          { repo: "pacca-cortex-api", tool: "uv" },
          { repo: "pacca-connector-code", tool: "uv" },
        ],
        (tool) => tool !== "npm"
      ),
    ]).toStrictEqual([
      ["uv", ["pacca-cortex-api", "pacca-connector-code"]],
      ["pnpm", ["pacca-synapse-ui"]],
    ]);
  });
});
