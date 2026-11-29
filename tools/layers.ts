import type { OxlintOverride } from "vite-plus/lint";

type Layer =
  | "actions"
  | "adapters"
  | "cli"
  | "diagnostics"
  | "domain"
  | "utils";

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

const OWNER = {
  "@commander-js/extra-typings": "cli",
  commander: "cli",
  nostics: "diagnostics",
} as const satisfies Readonly<Record<string, Layer>>;

const FORBIDDEN: Readonly<Partial<Record<Layer, Pattern[]>>> = {
  domain: [
    {
      group: ["node:*", "**/adapters/**"],
      message: "domain has no filesystem, processes, network or environment.",
    },
  ],
  utils: [{ group: ["../**"], message: "utils knows nothing about pacca." }],
};

const PROCESS = "Only src/main.ts touches the process.";

const restrictionsFor = (layer: Layer) => ({
  paths: [
    { message: PROCESS, name: "node:process" },
    ...Object.entries(OWNER)
      .filter(([, owner]) => owner !== layer)
      .map(([name, owner]) => ({
        message: `Only src/${owner}/ imports ${name}.`,
        name,
      })),
  ],
  patterns: FORBIDDEN[layer] ?? [],
});

export const layerOverrides: OxlintOverride[] = LAYERS.map((layer) => ({
  files: [`**/src/${layer}/**`],
  rules: {
    "no-restricted-globals": ["error", { message: PROCESS, name: "process" }],
    "no-restricted-imports": ["error", restrictionsFor(layer)],
  },
}));
