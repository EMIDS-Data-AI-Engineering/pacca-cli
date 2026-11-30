import { readFile } from "node:fs/promises";
import { userInfo } from "node:os";
import path from "node:path";

import * as z from "zod";

import { BranchSchema } from "../domain/branch.ts";
import type { Variant } from "../domain/commands.ts";
import type { ConfigReason, Problem } from "../domain/problems.ts";
import type { Env } from "../domain/settings.ts";
import { parseJson } from "../utils/json.ts";
import { hasErrorCode } from "../utils/node-error.ts";
import { userDirs } from "../utils/xdg.ts";
import { replaceFile } from "./files.ts";

const ConfigSchema = z.strictObject({
  branch: BranchSchema.optional(),
  fallback: BranchSchema.optional(),
  workspace: z
    .string()
    .refine((value) => path.isAbsolute(value))
    .optional(),
});

export type Saved = z.infer<typeof ConfigSchema>;

const EXPECTED = {
  branch: "branch",
  fallback: "branch",
  workspace: "absolute-path",
} as const satisfies Record<keyof Saved, ConfigReason<"bad-value">["expected"]>;

const isConfigKey = (key: PropertyKey | undefined): key is keyof Saved =>
  typeof key === "string" && Object.hasOwn(EXPECTED, key);

const NOTHING_SAVED: Saved = {};

const invalid = (file: string, reason: ConfigReason) =>
  ({ code: "PACCA_INVALID_CONFIG", file, reason }) satisfies Problem;

const outcome = (
  problems: readonly Problem<"PACCA_INVALID_CONFIG">[],
  saved: Saved
) => ({ problems, saved });

export const parseConfig = (file: string, text: string) => {
  const parsed = parseJson(text);

  if (!parsed.ok) {
    return outcome(
      [{ ...invalid(file, { kind: "not-json" }), cause: parsed.error }],
      NOTHING_SAVED
    );
  }

  const result = ConfigSchema.safeParse(parsed.value, { reportInput: true });

  if (result.success) {
    return outcome([], result.data);
  }

  return outcome(
    result.error.issues.flatMap((issue) => {
      if (issue.code === "unrecognized_keys") {
        return issue.keys.map((key) =>
          invalid(file, {
            json: JSON.stringify(issue.input?.[key]),
            kind: "unknown-key",
            key,
          })
        );
      }

      const [key] = issue.path;

      return [
        invalid(
          file,
          isConfigKey(key)
            ? {
                expected: EXPECTED[key],
                json: JSON.stringify(issue.input),
                kind: "bad-value",
                key,
              }
            : { json: JSON.stringify(issue.input), kind: "not-object" }
        ),
      ];
    }),
    NOTHING_SAVED
  );
};

const configFileOf = (env: Env) =>
  path.join(
    userDirs(env, () => userInfo().homedir).configHome,
    "pacca",
    "config.json"
  );

const readText = async (file: string) => {
  try {
    return { text: await readFile(file, "utf-8") };
  } catch (error) {
    return { error };
  }
};

export const readConfig = async (env: Env) => {
  const file = configFileOf(env);
  const read = await readText(file);

  if (!("error" in read)) {
    return { ...parseConfig(file, read.text), exists: true, file };
  }

  const exists = !hasErrorCode(read.error, "ENOENT");

  return {
    ...outcome(
      exists
        ? [{ ...invalid(file, { kind: "unreadable" }), cause: read.error }]
        : [],
      NOTHING_SAVED
    ),
    exists,
    file,
  };
};

/** Writes the config file whole, through a new file and a rename. */
export const saveConfig = (
  file: string,
  saved: Saved & { readonly workspace: string },
  at: { readonly pid: number; readonly variant: Variant }
) => {
  replaceFile(file, `${JSON.stringify(saved, null, 2)}\n`, {
    ...at,
    mode: null,
  });
};
