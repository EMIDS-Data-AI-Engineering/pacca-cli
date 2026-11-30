import { mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import type { TestProject } from "vite-plus/test/node";

import { REAL_GIT } from "../support/real-git.ts";
import { buildFixture } from "./build.ts";

declare module "vitest" {
  export interface ProvidedContext {
    readonly fixture: string;
  }
}

export const setup = (project: TestProject) => {
  const root = realpathSync(mkdtempSync(path.join(tmpdir(), "pacca-fixture-")));

  buildFixture(root, { file: REAL_GIT, searchPath: process.env.PATH ?? "" });
  project.provide("fixture", root);

  return () => {
    rmSync(root, { force: true, recursive: true });
  };
};
