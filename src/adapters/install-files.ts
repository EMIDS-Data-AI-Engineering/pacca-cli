import { createHash } from "node:crypto";
import { lstat, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";

import { STAMP, stampText } from "../domain/install.ts";
import type { OutputSight } from "../domain/install.ts";
import { CHECKOUT_FILES } from "../domain/recipes.ts";
import type { OutputDir } from "../domain/recipes.ts";
import { unlessGone } from "./files.ts";

/** The text of each file in the checkout that decides what to install. */
export const readCheckoutTexts = async (checkout: string) => {
  const read = await Promise.all(
    CHECKOUT_FILES.map(
      async (name) =>
        [
          name,
          await unlessGone(readFile(path.join(checkout, name), "utf-8")),
        ] as const
    )
  );

  return new Map(
    read.flatMap(([name, text]) =>
      text === null ? [] : [[name, text] as const]
    )
  );
};

export const fingerprintOf = (text: string) =>
  createHash("sha256").update(text).digest("hex");

const outputOf = (checkout: string, dir: OutputDir) => path.join(checkout, dir);

const stampOf = (checkout: string, dir: OutputDir) =>
  path.join(outputOf(checkout, dir), STAMP);

/** Whether the output directory is there, and its stamp when it has one. */
export const readOutput = async (checkout: string, dir: OutputDir) => {
  if ((await unlessGone(lstat(outputOf(checkout, dir)))) === null) {
    return { kind: "absent" } satisfies OutputSight;
  }

  return {
    kind: "present",
    stamp: await unlessGone(readFile(stampOf(checkout, dir), "utf-8")),
  } satisfies OutputSight;
};

/**
 * Empties the output directory for an install and stamps it as not complete,
 * so that an install cut short is stale and runs again next time.
 */
export const startOutput = async (
  checkout: string,
  dir: OutputDir,
  fingerprint: string
) => {
  await rm(outputOf(checkout, dir), { force: true, recursive: true });
  await mkdir(outputOf(checkout, dir));
  await writeFile(stampOf(checkout, dir), stampText(fingerprint, false));
};

/**
 * Stamps the output directory as complete. A tool may have removed the
 * directory, as `npm ci` does before it installs, so it is made again first.
 */
export const finishOutput = async (
  checkout: string,
  dir: OutputDir,
  fingerprint: string
) => {
  await mkdir(outputOf(checkout, dir), { recursive: true });
  await writeFile(stampOf(checkout, dir), stampText(fingerprint, true));
};

export const removeOutput = async (checkout: string, dir: OutputDir) => {
  await rm(outputOf(checkout, dir), { force: true, recursive: true });
};
