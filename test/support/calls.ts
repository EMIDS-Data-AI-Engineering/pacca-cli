import { existsSync, readFileSync } from "node:fs";

import { dockerLog, gitLog, installLog } from "./helpers.ts";
import type { Sandbox } from "./helpers.ts";

interface Call {
  readonly args: readonly string[];
  readonly cwd: string;
  readonly env: Readonly<Record<string, string>>;
}

const valuesAfter = (prefix: string, lines: readonly string[]) =>
  lines.flatMap((line) =>
    line.startsWith(prefix) ? [line.slice(prefix.length)] : []
  );

const callOf = (lines: readonly string[]) => {
  const call: Call = {
    args: valuesAfter("arg ", lines),
    cwd: valuesAfter("call ", lines).join(""),
    env: Object.fromEntries(
      valuesAfter("env ", lines).map((pair) => {
        const [name = "", ...value] = pair.split("=");

        return [name, value.join("=")];
      })
    ),
  };

  return call;
};

const recordsIn = (log: string) => {
  const lines = existsSync(log) ? readFileSync(log, "utf-8").split("\n") : [];
  const records: string[][] = [];

  for (const line of lines) {
    if (line.startsWith("call ")) {
      records.push([line]);
    } else if (line !== "end") {
      records.at(-1)?.push(line);
    }
  }

  return records;
};

/**
 * Each call pacca made to docker, through the stub, in the order they began,
 * with what each compose file after the first held.
 */
export const dockerCalls = (sandbox: Sandbox) =>
  recordsIn(dockerLog(sandbox)).map((lines) => ({
    ...callOf(lines),
    overrides: valuesAfter("override ", lines),
  }));

/** Each call pacca made to git, through the stub, in the order they began. */
export const gitCalls = (sandbox: Sandbox) =>
  recordsIn(gitLog(sandbox)).map((lines) => callOf(lines));

/**
 * Each call pacca made to npm, pnpm, uv, or node, through the stub, in the
 * order they began, with the tool's name.
 */
export const installCalls = (sandbox: Sandbox) =>
  recordsIn(installLog(sandbox)).map((lines) => ({
    ...callOf(lines),
    tool: valuesAfter("tool ", lines).join(""),
  }));
