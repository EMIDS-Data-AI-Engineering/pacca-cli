import { createHash } from "node:crypto";
import {
  lstat,
  mkdir,
  opendir,
  readdir,
  readFile,
  rm,
  writeFile,
} from "node:fs/promises";
import path from "node:path";

import { STAMP, stampText } from "../domain/install.ts";
import type { OutputSight } from "../domain/install.ts";
import { CHECKOUT_FILES, recipesOf } from "../domain/recipes.ts";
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

/** Whether the checkout's files declare packages for `pacca install`. */
export const declaresPackages = async (checkout: string) => {
  const { fault, recipes } = recipesOf(
    checkout,
    await readCheckoutTexts(checkout)
  );

  return recipes.length > 0 || fault !== null;
};

export const fingerprintOf = (text: string) =>
  createHash("sha256").update(text).digest("hex");

const outputOf = (checkout: string, dir: OutputDir) => path.join(checkout, dir);

const stampOf = (checkout: string, dir: OutputDir) =>
  path.join(outputOf(checkout, dir), STAMP);

const isEmpty = async (dir: string) => {
  const opened = await opendir(dir);

  try {
    return (await opened.read()) === null;
  } finally {
    await opened.close();
  }
};

/**
 * What stands where the output directory goes, and its stamp when it has
 * one. pacca makes only real directories, so a link or a file there is never
 * pacca's.
 */
export const readOutput = async (checkout: string, dir: OutputDir) => {
  const output = outputOf(checkout, dir);
  const entry = await unlessGone(lstat(output));

  if (entry === null) {
    return { kind: "absent" } satisfies OutputSight;
  }

  if (!entry.isDirectory()) {
    return { kind: "present", stamp: null } satisfies OutputSight;
  }

  const stamp = await unlessGone(readFile(stampOf(checkout, dir), "utf-8"));

  if (stamp === null && (await isEmpty(output))) {
    return { kind: "empty" } satisfies OutputSight;
  }

  return { stamp, kind: "present" } satisfies OutputSight;
};

const emptyBesideStamp = async (output: string) => {
  const names = await readdir(output);

  await Promise.all(
    names
      .filter((name) => name !== STAMP)
      .map(async (name) => {
        await rm(path.join(output, name), { force: true, recursive: true });
      })
  );
};

/**
 * Readies the output directory for an install: a real directory that holds
 * only a stamp that is not complete. The stamp goes in before anything is
 * removed, so an install stopped at any point leaves an output that is stale
 * or empty, and installs again next time.
 */
export const startOutput = async (
  checkout: string,
  dir: OutputDir,
  fingerprint: string
) => {
  const output = outputOf(checkout, dir);
  const entry = await unlessGone(lstat(output));

  if (entry !== null && !entry.isDirectory()) {
    await rm(output, { force: true, recursive: true });
  }

  await mkdir(output, { recursive: true });
  await writeFile(stampOf(checkout, dir), stampText(fingerprint, false));
  await emptyBesideStamp(output);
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

/**
 * Removes an output directory pacca made. Its stamp is marked not complete
 * first and goes last, so a removal stopped part way leaves an output that
 * installs again, and that `--remove` still knows as pacca's.
 */
export const removeOutput = async (checkout: string, dir: OutputDir) => {
  const output = outputOf(checkout, dir);

  await writeFile(stampOf(checkout, dir), stampText("", false));
  await emptyBesideStamp(output);
  await rm(output, { force: true, recursive: true });
};
