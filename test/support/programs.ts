import { accessSync, constants, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const FIXTURE_BIN = fileURLToPath(
  new URL("../fixture/bin", import.meta.url)
);

const isExecutableFile = (file: string) => {
  try {
    accessSync(file, constants.X_OK);
  } catch {
    return false;
  }

  return statSync(file).isFile();
};

export const onPath = (program: string) =>
  (process.env.PATH ?? "")
    .split(path.delimiter)
    .filter((dir) => path.isAbsolute(dir) && dir !== FIXTURE_BIN)
    .map((dir) => path.join(dir, program))
    .find((file) => isExecutableFile(file)) ?? program;

export const REAL_GIT = onPath("git");

export const PYTHON3 = onPath("python3");
