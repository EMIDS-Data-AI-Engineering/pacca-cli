import { describe, expect, it } from "vite-plus/test";

import {
  CHECKOUT_FILES,
  fingerprintText,
  imageNodeMajor,
  nodeMajorOf,
  recipesOf,
} from "./recipes.ts";
import type { CheckoutFile } from "./recipes.ts";

const CHECKOUT = "/work/pacca-cortex-api/dev";

const textsOf = (texts: Partial<Record<CheckoutFile, string>>) =>
  new Map(
    CHECKOUT_FILES.flatMap((name) => {
      const text = texts[name];

      return text === undefined ? [] : [[name, text] as const];
    })
  );

const VENV = ["venv", "--allow-existing", `${CHECKOUT}/.venv`];

const PIP = ["pip", "install", "--python", `${CHECKOUT}/.venv/bin/python`];

const commandsOf = (texts: Partial<Record<CheckoutFile, string>>) =>
  recipesOf(CHECKOUT, textsOf(texts)).recipes.map(({ dir, steps, tool }) => ({
    dir,
    tool,
    steps: steps.map(({ args, program }) => [program, ...args]),
  }));

describe(recipesOf, () => {
  it("declares nothing for a checkout with none of the files", () => {
    expect(recipesOf(CHECKOUT, textsOf({}))).toStrictEqual({
      fault: null,
      recipes: [],
    });
  });

  it("runs npm ci for a package-lock.json", () => {
    expect(
      commandsOf({ "package-lock.json": "{}", "package.json": "{}" })
    ).toStrictEqual([
      { dir: "node_modules", steps: [["npm", "ci"]], tool: "npm" },
    ]);
  });

  it("prefers a pnpm lockfile over a package-lock.json", () => {
    expect(
      commandsOf({
        "package-lock.json": "{}",
        "package.json": "{}",
        "pnpm-lock.yaml": "lockfileVersion: '9.0'",
      })
    ).toStrictEqual([
      {
        dir: "node_modules",
        steps: [["pnpm", "install", "--frozen-lockfile"]],
        tool: "pnpm",
      },
    ]);
  });

  it("installs requirements.txt and requirements-dev.txt into .venv, and ignores a pyproject.toml beside them", () => {
    expect(
      commandsOf({
        "pyproject.toml": "[project]\nname = 'x'\n",
        "requirements-dev.txt": "pytest\n",
        "requirements.txt": "fastapi\n",
      })
    ).toStrictEqual([
      {
        dir: ".venv",
        steps: [
          ["uv", ...VENV],
          [
            "uv",
            ...PIP,
            "-r",
            "requirements.txt",
            "-r",
            "requirements-dev.txt",
          ],
        ],
        tool: "uv",
      },
    ]);
  });

  it("leaves out requirements-dev.txt when it is not there", () => {
    expect(
      commandsOf({ "requirements.txt": "fastapi\n" })[0]?.steps
    ).toStrictEqual([
      ["uv", ...VENV],
      ["uv", ...PIP, "-r", "requirements.txt"],
    ]);
  });

  it("installs a pyproject.toml with a [project] table, with its extras", () => {
    expect(
      commandsOf({
        "pyproject.toml":
          "[project]\nname = 'x'\n[project.optional-dependencies]\ndev = ['pytest']\n",
      })[0]?.steps
    ).toStrictEqual([
      ["uv", ...VENV],
      ["uv", ...PIP, "-e", ".", "-r", "pyproject.toml", "--all-extras"],
    ]);
  });

  it("declares nothing for a pyproject.toml of tool settings only", () => {
    expect(
      recipesOf(
        CHECKOUT,
        textsOf({ "pyproject.toml": "[tool.ruff]\nline-length = 88\n" })
      )
    ).toStrictEqual({ fault: null, recipes: [] });
  });

  it("gives where a pyproject.toml stops being TOML, and keeps the Node recipe", () => {
    const { fault, recipes } = recipesOf(
      CHECKOUT,
      textsOf({
        "package-lock.json": "{}",
        "pyproject.toml": "[project\nname = 'x'\n",
      })
    );

    expect({ fault, tools: recipes.map(({ tool }) => tool) }).toStrictEqual({
      fault: { column: 9, detail: "illegal character in key", line: 1 },
      tools: ["npm"],
    });
  });

  it("reads no pyproject.toml when requirements.txt decides", () => {
    expect(
      recipesOf(
        CHECKOUT,
        textsOf({ "pyproject.toml": "[project", "requirements.txt": "x\n" })
      ).fault
    ).toBeNull();
  });

  it("declares both a Node and a Python recipe for one checkout", () => {
    expect(
      commandsOf({ "package-lock.json": "{}", "requirements.txt": "x\n" }).map(
        ({ tool }) => tool
      )
    ).toStrictEqual(["npm", "uv"]);
  });

  it.each([
    { dockerfile: "FROM python:3.12.15-slim\n", python: "3.12" },
    { dockerfile: "FROM python:3.12\n", python: "3.12" },
    {
      dockerfile: "FROM --platform=linux/amd64 python:3.11-bookworm AS base\n",
      python: "3.11",
    },
    {
      dockerfile: "FROM node:22 AS ui\nRUN true\nfrom python:3.13.1 AS api\n",
      python: "3.13",
    },
    { dockerfile: "FROM python:slim\n", python: null },
    { dockerfile: "FROM ubuntu:24.04\n", python: null },
    { dockerfile: "# FROM python:3.12\nFROM ubuntu\n", python: null },
  ])("takes --python $python from $dockerfile", ({ dockerfile, python }) => {
    expect(
      commandsOf({ Dockerfile: dockerfile, "requirements.txt": "x\n" })[0]
        ?.steps[0]
    ).toStrictEqual([
      "uv",
      "venv",
      ...(python === null ? [] : ["--python", python]),
      "--allow-existing",
      `${CHECKOUT}/.venv`,
    ]);
  });
});

describe(fingerprintText, () => {
  const [recipe] = recipesOf(
    CHECKOUT,
    textsOf({ "package-lock.json": "{}", "package.json": "{}" })
  ).recipes;

  if (recipe === undefined) {
    throw new Error("the npm recipe is missing");
  }

  const texts = (more: Partial<Record<CheckoutFile, string>>) =>
    fingerprintText(
      recipe,
      textsOf({ "package-lock.json": "{}", "package.json": "{}", ...more })
    );

  it("changes with an input's content, and with an input that appears", () => {
    expect(
      new Set([
        texts({}),
        texts({ "package-lock.json": "{ }" }),
        texts({ "package.json": '{"name":"x"}' }),
      ]).size
    ).toBe(3);
  });

  it("ignores files that are not the recipe's inputs", () => {
    expect(
      fingerprintText(
        recipe,
        textsOf({ "package-lock.json": "{}", Dockerfile: "FROM node:22\n" })
      )
    ).toBe(fingerprintText(recipe, textsOf({ "package-lock.json": "{}" })));
  });

  it("counts a missing input as missing, not as empty", () => {
    expect(
      fingerprintText(
        recipe,
        textsOf({ "package-lock.json": "{}", "package.json": "" })
      )
    ).not.toBe(fingerprintText(recipe, textsOf({ "package-lock.json": "{}" })));
  });

  const pythonFingerprint = (given: Partial<Record<CheckoutFile, string>>) => {
    const [python] = recipesOf(CHECKOUT, textsOf(given)).recipes;

    if (python === undefined) {
      throw new Error("the Python recipe is missing");
    }

    return fingerprintText(python, textsOf(given));
  };

  it("changes with requirements-dev.txt, which the recipe installs beside requirements.txt", () => {
    expect(
      pythonFingerprint({
        "requirements-dev.txt": "pytest\n",
        "requirements.txt": "fastapi\n",
      })
    ).not.toBe(
      pythonFingerprint({
        "requirements-dev.txt": "pytest\nruff\n",
        "requirements.txt": "fastapi\n",
      })
    );
  });

  it("changes with the recipe's commands, such as the Python the Dockerfile names, though the Dockerfile is no input", () => {
    expect(
      pythonFingerprint({
        Dockerfile: "FROM python:3.12-slim\n",
        "requirements.txt": "fastapi\n",
      })
    ).not.toBe(
      pythonFingerprint({
        Dockerfile: "FROM python:3.13-slim\n",
        "requirements.txt": "fastapi\n",
      })
    );
  });
});

describe(imageNodeMajor, () => {
  it.each([
    { expected: 22, texts: { Dockerfile: "FROM node:22-alpine\n" } },
    {
      expected: 20,
      texts: {
        Dockerfile: "FROM --platform=$BUILDPLATFORM node:20.11 AS build\n",
      },
    },
    {
      expected: 22,
      texts: { ".node-version": "22.12.0\n", Dockerfile: "FROM nginx:1.27\n" },
    },
    { expected: 24, texts: { ".node-version": "v24\n" } },
    {
      expected: 18,
      texts: { ".node-version": "22.12.0\n", Dockerfile: "FROM node:18\n" },
    },
    { expected: null, texts: { ".node-version": "lts/iron\n" } },
    { expected: null, texts: {} },
  ])("gives $expected for $texts", ({ expected, texts }) => {
    expect(imageNodeMajor(textsOf(texts))).toBe(expected);
  });
});

describe(nodeMajorOf, () => {
  it.each([
    { expected: 26, printed: "v26.13.1\n" },
    { expected: 22, printed: "v22.12.0" },
    { expected: null, printed: "node: command not found" },
  ])("reads $expected from $printed", ({ expected, printed }) => {
    expect(nodeMajorOf(printed)).toBe(expected);
  });
});
