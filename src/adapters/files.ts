import { readFileSync } from "node:fs";
import { stat } from "node:fs/promises";

import { hasErrorCode } from "../utils/node-error.ts";

const GONE = ["ENOENT", "ENOTDIR"];

export const unlessGone = async <Value>(
  read: Promise<Value>,
  gone: readonly string[] = GONE
) => {
  try {
    return await read;
  } catch (error) {
    if (gone.some((code) => hasErrorCode(error, code))) {
      return null;
    }

    throw error;
  }
};

export const statOf = async (file: string) => await unlessGone(stat(file));

export const exists = async (file: string) => (await statOf(file)) !== null;

export const readTextUnlessGone = (file: string) => {
  try {
    return readFileSync(file, "utf-8");
  } catch (error) {
    if (hasErrorCode(error, "ENOENT")) {
      return null;
    }

    throw error;
  }
};
