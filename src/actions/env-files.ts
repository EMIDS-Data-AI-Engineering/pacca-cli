import path from "node:path";

import type { ComposeStack } from "../adapters/compose.ts";
import { statOf } from "../adapters/files.ts";
import { isExecutableFile } from "../adapters/run.ts";
import type { Runner } from "../adapters/run.ts";
import type { Variant } from "../domain/commands.ts";
import { listOf } from "../domain/format.ts";
import { doneLine, noteLine } from "../domain/lines.ts";
import { PaccaError } from "../domain/problems.ts";
import type { Problem } from "../domain/problems.ts";
import { sessionKeyNeed } from "../domain/session-key.ts";
import type { Stack } from "../domain/stack.ts";
import type { Styles } from "../domain/styles.ts";
import { shownPath } from "../utils/paths.ts";

type Say = (line: (styles: Styles) => string) => void;

const SCRIPT = path.join("scripts", "local-session-key");

const KEY_TOOLS = ["openssl", "python3"] as const;

const makeSessionKey = async ({
  cwd,
  runner,
  say,
  stack,
  variant,
}: {
  readonly cwd: string;
  readonly runner: Runner;
  readonly say: Say;
  readonly stack: ComposeStack;
  readonly variant: Variant;
}) => {
  const tools = await Promise.all(
    KEY_TOOLS.map(async (tool) => ({ found: await runner.find(tool), tool }))
  );

  const [first, ...rest] = tools.flatMap(({ found, tool }) =>
    found === null
      ? [
          {
            tool,
            variant,
            code: "PACCA_TOOL_MISSING",
            repos: [],
          } satisfies Problem,
        ]
      : []
  );

  if (first !== undefined) {
    throw new PaccaError([first, ...rest]);
  }

  const script = path.join(stack.plane, SCRIPT);

  const keyFailed = (reason: Problem<"PACCA_SESSION_KEY_FAILED">["reason"]) =>
    new PaccaError([
      { reason, script, variant, code: "PACCA_SESSION_KEY_FAILED" },
    ]);

  if (!(await isExecutableFile(script))) {
    throw keyFailed({ kind: "no-script" });
  }

  const ran = await runner.runFile(script, [], {
    cwd: stack.plane,
    env: stack.variables,
  });

  if (ran.code !== 0) {
    runner.showTail(ran.tail);

    throw keyFailed({
      exit: ran.code,
      kind: "failed",
      signal: ran.signal,
      tail: ran.tail,
    });
  }

  const keys = await stack.sessionKeys();

  const missing = keys.flatMap(({ exists, path: file }) =>
    exists ? [] : [file]
  );

  if (missing.length > 0) {
    throw keyFailed({ missing, kind: "incomplete" });
  }

  say((styles) =>
    doneLine(`made the session key with ${shownPath(script, cwd)}`, styles)
  );
};

/** An env file the compose config reads that does not exist, and who reads it. */
export interface MissingEnvFile {
  readonly file: string;
  readonly services: readonly string[];
}

const missingEnvFiles = async ({ services }: Stack) => {
  const readers = new Map<string, string[]>();

  for (const { envFiles, name } of services) {
    for (const { path: file } of envFiles) {
      readers.set(file, [...(readers.get(file) ?? []), name]);
    }
  }

  const found = await Promise.all(
    [...readers].map(async ([file, names]) => ({
      file,
      services: names,
      stats: await statOf(file),
    }))
  );

  return found.flatMap(({ file, services: names, stats }) =>
    stats === null ? [{ file, services: names } satisfies MissingEnvFile] : []
  );
};

/** The note for an env file nothing makes. */
export const envFileNote = ({ file, services }: MissingEnvFile, cwd: string) =>
  `${shownPath(file, cwd)} does not exist, and ${listOf(services)} ${services.length === 1 ? "reads" : "read"} it. pacca does not make it`;

/**
 * Makes the session key when the compose config reads a key file that is
 * missing, then notes each env file the config reads that does not exist.
 * It gives those, so that a later failure can repeat them.
 */
export const prepareEnvFiles = async (input: {
  readonly config: Stack;
  readonly cwd: string;
  readonly runner: Runner;
  readonly say: Say;
  readonly stack: ComposeStack;
  readonly variant: Variant;
}) => {
  const need = sessionKeyNeed(input.config, await input.stack.sessionKeys());

  if (need.kind === "missing") {
    await makeSessionKey(input);
  }

  const missing = await missingEnvFiles(input.config);

  for (const each of missing) {
    input.say((styles) => noteLine(envFileNote(each, input.cwd), styles));
  }

  if (need.kind !== "missing" && missing.length === 0) {
    input.say((styles) =>
      doneLine("every env file the compose config reads exists", styles)
    );
  }

  return missing;
};
