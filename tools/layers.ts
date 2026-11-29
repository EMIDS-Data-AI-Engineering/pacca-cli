import type { OxlintOverride } from "vite-plus/lint";

type Layer =
  | "actions"
  | "adapters"
  | "cli"
  | "diagnostics"
  | "domain"
  | "utils";

interface Scope {
  readonly file?: string;
  readonly layer: Layer;
}

interface Owned {
  readonly exportName?: string;
  readonly name: string;
  readonly owner: Scope;
}

interface Pattern {
  group: string[];
  message: string;
}

const LAYERS: readonly Layer[] = [
  "actions",
  "adapters",
  "cli",
  "diagnostics",
  "domain",
  "utils",
];

const OWNED: readonly Owned[] = [
  { name: "@commander-js/extra-typings", owner: { layer: "cli" } },
  { name: "commander", owner: { layer: "cli" } },
  { name: "nostics", owner: { layer: "diagnostics" } },
  { name: "node:child_process", owner: { file: "run.ts", layer: "adapters" } },
  {
    exportName: "styleText",
    name: "node:util",
    owner: { file: "terminal.ts", layer: "adapters" },
  },
];

const NO_ACTIONS_OR_CLI: Pattern = {
  group: ["**/actions/**", "**/cli/**"],
  message: "domain and adapters import nothing from actions/ or cli/.",
};

const FORBIDDEN: Readonly<Partial<Record<Layer, Pattern[]>>> = {
  actions: [
    { group: ["**/cli/**"], message: "actions imports nothing from cli/." },
  ],
  adapters: [NO_ACTIONS_OR_CLI],
  domain: [
    {
      group: ["node:*", "**/adapters/**"],
      message: "domain has no filesystem, processes, network or environment.",
    },
    NO_ACTIONS_OR_CLI,
  ],
  utils: [{ group: ["../**"], message: "utils knows nothing about pacca." }],
};

const PROCESS = "Only src/main.ts touches the process.";

const where = ({ file = "", layer }: Scope) => `src/${layer}/${file}`;

const owns = (owner: Scope, scope: Scope) =>
  owner.layer === scope.layer &&
  (owner.file === undefined || owner.file === scope.file);

const restriction = ({ exportName, name, owner }: Owned) =>
  exportName === undefined
    ? { message: `Only ${where(owner)} imports ${name}.`, name }
    : {
        importNames: ["default", exportName],
        message: `Only ${where(owner)} imports ${exportName} from ${name}.`,
        name,
      };

const overrideFor = (scope: Scope) =>
  ({
    files: [`**/src/${scope.layer}/${scope.file ?? "**"}`],
    rules: {
      "no-restricted-globals": ["error", { message: PROCESS, name: "process" }],
      "no-restricted-imports": [
        "error",
        {
          paths: [
            { message: PROCESS, name: "node:process" },
            ...OWNED.flatMap((owned) =>
              owns(owned.owner, scope) ? [] : [restriction(owned)]
            ),
          ],
          patterns: FORBIDDEN[scope.layer] ?? [],
        },
      ],
    },
  }) satisfies OxlintOverride;

export const layerOverrides: OxlintOverride[] = [
  ...LAYERS.map((layer) => overrideFor({ layer })),
  // WARNING: keep file overrides last. A later override replaces an earlier one's rule settings.
  ...OWNED.flatMap(({ owner }) =>
    owner.file === undefined ? [] : [overrideFor(owner)]
  ),
];
