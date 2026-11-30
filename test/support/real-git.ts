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

export const REAL_GIT =
  (process.env.PATH ?? "")
    .split(path.delimiter)
    .filter((dir) => path.isAbsolute(dir) && dir !== FIXTURE_BIN)
    .map((dir) => path.join(dir, "git"))
    .find((file) => isExecutableFile(file)) ?? "git";
