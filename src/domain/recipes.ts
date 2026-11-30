import { parse, TomlError } from "smol-toml";
import * as z from "zod";

import type { Program } from "./tools.ts";

const FILES = {
  dockerfile: "Dockerfile",
  nodeVersion: ".node-version",
  npmLock: "package-lock.json",
  packageJson: "package.json",
  pnpmLock: "pnpm-lock.yaml",
  pnpmWorkspace: "pnpm-workspace.yaml",
  pyproject: "pyproject.toml",
  requirements: "requirements.txt",
  requirementsDev: "requirements-dev.txt",
} as const;

export type CheckoutFile = (typeof FILES)[keyof typeof FILES];

/** The files of a checkout that decide what `install` does there. */
export const CHECKOUT_FILES: readonly CheckoutFile[] = Object.values(FILES);

/** The text of each checkout file that is there. */
export type CheckoutTexts = ReadonlyMap<CheckoutFile, string>;

export type InstallKind = "node" | "python";

export type InstallTool = Extract<Program, "npm" | "pnpm" | "uv">;

export const OUTPUT_DIRS = ["node_modules", ".venv"] as const;

export type OutputDir = (typeof OUTPUT_DIRS)[number];

export interface Step {
  readonly args: readonly string[];
  readonly program: InstallTool;
}

export interface Recipe {
  readonly dir: OutputDir;
  readonly inputs: readonly CheckoutFile[];
  readonly kind: InstallKind;
  readonly steps: readonly Step[];
  readonly tool: InstallTool;
}

/** Where a `pyproject.toml` stops being TOML. */
export interface TomlFault {
  readonly column: number;
  readonly detail: string;
  readonly line: number;
}

const PNPM: Recipe = {
  dir: "node_modules",
  inputs: [FILES.packageJson, FILES.pnpmLock, FILES.pnpmWorkspace],
  kind: "node",
  steps: [{ args: ["install", "--frozen-lockfile"], program: "pnpm" }],
  tool: "pnpm",
};

const NPM: Recipe = {
  dir: "node_modules",
  inputs: [FILES.packageJson, FILES.npmLock],
  kind: "node",
  steps: [{ args: ["ci"], program: "npm" }],
  tool: "npm",
};

const nodeRecipe = (texts: CheckoutTexts) => {
  if (texts.has(FILES.pnpmLock)) {
    return PNPM;
  }

  return texts.has(FILES.npmLock) ? NPM : null;
};

const PYTHON_VERSION = /^\d+\.\d+/u;

const LEADING_NUMBER = /^\d+/u;

const NODE_VERSION = /^v?(?<major>\d+)(?:\.\d+){0,2}$/u;

const FROM = "FROM";

const baseImageOf = (line: string) => {
  const [instruction, ...rest] = line.trim().split(/\s+/u);

  return instruction?.toUpperCase() === FROM
    ? (rest.find((word) => !word.startsWith("--")) ?? null)
    : null;
};

const tagsOf = (dockerfile: string | undefined, image: string) =>
  (dockerfile ?? "").split("\n").flatMap((line) => {
    const base = baseImageOf(line);

    return base?.startsWith(`${image}:`) === true
      ? [base.slice(image.length + 1)]
      : [];
  });

const firstMatch = (tags: readonly string[], pattern: RegExp) =>
  tags
    .map((tag) => pattern.exec(tag)?.[0])
    .find((found) => found !== undefined) ?? null;

const venvStep = (checkout: string, python: string | null) =>
  ({
    args: [
      "venv",
      ...(python === null ? [] : ["--python", python]),
      "--allow-existing",
      `${checkout}/.venv`,
    ],
    program: "uv",
  }) satisfies Step;

const pipStep = (checkout: string, args: readonly string[]) =>
  ({
    args: [
      "pip",
      "install",
      "--python",
      `${checkout}/.venv/bin/python`,
      ...args,
    ],
    program: "uv",
  }) satisfies Step;

const python = (
  checkout: string,
  texts: CheckoutTexts,
  {
    inputs,
    install,
  }: {
    readonly inputs: readonly CheckoutFile[];
    readonly install: readonly string[];
  }
) =>
  ({
    inputs,
    dir: ".venv",
    kind: "python",
    steps: [
      venvStep(
        checkout,
        firstMatch(
          tagsOf(texts.get(FILES.dockerfile), "python"),
          PYTHON_VERSION
        )
      ),
      pipStep(checkout, install),
    ],
    tool: "uv",
  }) satisfies Recipe;

const WithProjectSchema = z.object({
  project: z.record(z.string(), z.unknown()),
});

const FAULT_PREFIX = "Invalid TOML document: ";

const faultOf = ({ column, line, message }: TomlError) => {
  const [first = ""] = message.split("\n");

  return {
    column,
    line,
    detail: first.startsWith(FAULT_PREFIX)
      ? first.slice(FAULT_PREFIX.length)
      : first,
  } satisfies TomlFault;
};

const readPyproject = (text: string) => {
  try {
    return { hasProject: WithProjectSchema.safeParse(parse(text)).success };
  } catch (error) {
    if (error instanceof TomlError) {
      return { fault: faultOf(error) };
    }

    throw error;
  }
};

const fromRequirements = (checkout: string, texts: CheckoutTexts) =>
  python(checkout, texts, {
    inputs: [FILES.requirements, FILES.requirementsDev],
    install: [
      "-r",
      FILES.requirements,
      ...(texts.has(FILES.requirementsDev)
        ? ["-r", FILES.requirementsDev]
        : []),
    ],
  });

const fromPyproject = (checkout: string, texts: CheckoutTexts) =>
  python(checkout, texts, {
    inputs: [FILES.pyproject],
    install: ["-e", ".", "-r", FILES.pyproject, "--all-extras"],
  });

const pythonRecipe = (checkout: string, texts: CheckoutTexts) => {
  if (texts.has(FILES.requirements)) {
    return { fault: null, recipe: fromRequirements(checkout, texts) };
  }

  const pyproject = texts.get(FILES.pyproject);

  if (pyproject === undefined) {
    return { fault: null, recipe: null };
  }

  const read = readPyproject(pyproject);

  if ("fault" in read) {
    return { fault: read.fault, recipe: null };
  }

  return {
    fault: null,
    recipe: read.hasProject ? fromPyproject(checkout, texts) : null,
  };
};

/**
 * What a checkout declares: at most one Node recipe and one Python recipe,
 * and where its `pyproject.toml` is not TOML when that file decides.
 */
export const recipesOf = (checkout: string, texts: CheckoutTexts) => {
  const node = nodeRecipe(texts);
  const { fault, recipe } = pythonRecipe(checkout, texts);

  return {
    fault,
    recipes: [node, recipe].filter((each) => each !== null),
  };
};

/**
 * The text the install stamp's fingerprint hashes: the recipe's commands, and
 * each input file's name and content, null for one that is missing.
 */
export const fingerprintText = (recipe: Recipe, texts: CheckoutTexts) =>
  JSON.stringify({
    inputs: recipe.inputs.map((name) => [name, texts.get(name) ?? null]),
    steps: recipe.steps.map(({ args, program }) => [program, ...args]),
  });

/** The major version in what `node --version` prints, such as `v26.13.1`. */
export const nodeMajorOf = (printed: string) => {
  const major = NODE_VERSION.exec(printed.trim())?.groups?.major;

  return major === undefined ? null : Number(major);
};

/**
 * The major version of the Node a UI image runs: from the first
 * `FROM node:<version>` line of its Dockerfile, or else from `.node-version`.
 */
export const imageNodeMajor = (texts: CheckoutTexts) => {
  const based = firstMatch(
    tagsOf(texts.get(FILES.dockerfile), "node"),
    LEADING_NUMBER
  );

  return based === null
    ? nodeMajorOf(texts.get(FILES.nodeVersion) ?? "")
    : Number(based);
};
