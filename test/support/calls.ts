import { existsSync, readFileSync } from "node:fs";

import { dockerLog } from "./helpers.ts";
import type { Sandbox } from "./helpers.ts";

interface Call {
  readonly args: readonly string[];
  readonly cwd: string;
  readonly env: Readonly<Record<string, string>>;
}

const callOf = (record: string) => {
  const lines = record.split("\n");
  const [first = ""] = lines;

  const call: Call = {
    args: lines.flatMap((line) =>
      line.startsWith("arg ") ? [line.slice("arg ".length)] : []
    ),
    cwd: first.slice("call ".length),
    env: Object.fromEntries(
      lines.flatMap((line) => {
        const [name = "", ...value] = line.slice("env ".length).split("=");

        return line.startsWith("env ") ? [[name, value.join("=")]] : [];
      })
    ),
  };

  return call;
};

export const dockerCalls = (sandbox: Sandbox) => {
  const log = dockerLog(sandbox);
  const text = existsSync(log) ? readFileSync(log, "utf-8") : "";

  return text
    .split("end\n")
    .filter((record) => record.startsWith("call "))
    .map((record) => callOf(record));
};
