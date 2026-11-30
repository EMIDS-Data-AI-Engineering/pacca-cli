import { spawn } from "node:child_process";
import { once } from "node:events";
import { constants } from "node:fs";
import { access, stat } from "node:fs/promises";
import path from "node:path";

import type { Variant } from "../domain/commands.ts";
import { PaccaError } from "../domain/problems.ts";
import { isCheckoutVariable } from "../domain/repos.ts";
import type { Env } from "../domain/settings.ts";
import type { Program } from "../domain/tools.ts";
import { hasErrorCode } from "../utils/node-error.ts";

const TAIL_LINES = 20;

const LONGEST_PARTIAL_LINE = 4096;

const NOT_THERE = ["EACCES", "ELOOP", "ENAMETOOLONG", "ENOENT", "ENOTDIR"];

const isExecutableFile = async (file: string) => {
  try {
    await access(file, constants.X_OK);

    const stats = await stat(file);

    return stats.isFile();
  } catch (error) {
    if (NOT_THERE.some((code) => hasErrorCode(error, code))) {
      return false;
    }

    throw error;
  }
};

export const findOnPath = async (
  program: string,
  searchPath: string | undefined
) => {
  const dirs = (searchPath ?? "")
    .split(path.delimiter)
    .filter((dir) => path.isAbsolute(dir));

  for (const dir of dirs) {
    const candidate = path.join(dir, program);

    // oxlint-disable-next-line no-await-in-loop -- PATH order is the behaviour: the first directory that holds the program wins
    if (await isExecutableFile(candidate)) {
      return candidate;
    }
  }

  return null;
};

const keepTail = () => {
  let lines: readonly string[] = [];
  let partial = "";

  return {
    add: (chunk: string) => {
      const parts = `${partial}${chunk}`.split("\n");

      partial = (parts.pop() ?? "").slice(-LONGEST_PARTIAL_LINE);
      lines = [...lines, ...parts].slice(-TAIL_LINES);
    },
    lines: () =>
      partial === "" ? lines : [...lines, partial].slice(-TAIL_LINES),
  };
};

type Writer = Pick<NodeJS.WritableStream, "write">;

export type CallEnv = Env & { readonly PATH?: never };

type Forward = (text: string) => void;

type StderrMode = "keep" | "stream";

const withoutCheckoutVariables = (env: Env) =>
  Object.fromEntries(
    Object.entries(env).filter(([name]) => !isCheckoutVariable(name))
  );

export const createRunner = ({
  env,
  quiet,
  stderr,
}: {
  readonly env: Env;
  readonly quiet: boolean;
  readonly stderr: Writer;
}) => {
  const passed = withoutCheckoutVariables(env);

  const start = async (
    file: string,
    program: Program,
    args: readonly string[],
    {
      cwd,
      extra,
      forward,
      mode,
    }: {
      readonly cwd: string;
      readonly extra: CallEnv;
      readonly forward: Forward | undefined;
      readonly mode: StderrMode;
    }
  ) => {
    const child = spawn(file, args, {
      cwd,
      env: { ...passed, ...extra },
      argv0: program,
      stdio: ["inherit", "pipe", "pipe"],
    });

    const tail = keepTail();
    let stdout = "";

    child.stdout.setEncoding("utf-8");
    child.stdout.on("data", (chunk: string) => {
      if (forward === undefined) {
        stdout += chunk;
      } else {
        forward(chunk);
      }
    });

    child.stderr.setEncoding("utf-8");
    child.stderr.on("data", (chunk: string) => {
      tail.add(chunk);

      if (!quiet && mode === "stream") {
        stderr.write(chunk);
      }
    });

    await once(child, "close");

    return {
      stdout,
      code: child.exitCode,
      signal: child.signalCode,
      tail: tail.lines(),
    };
  };

  return {
    find: async (program: Program) => await findOnPath(program, env.PATH),
    run: async (
      program: Program,
      args: readonly string[],
      {
        cwd,
        forward,
        variant,
        env: extra = {},
        stderr: mode = "stream",
      }: {
        readonly cwd: string;
        readonly variant: Variant;
        readonly env?: CallEnv;
        readonly forward?: Forward | undefined;
        readonly stderr?: StderrMode;
      }
    ) => {
      const file = await findOnPath(program, env.PATH);

      if (file === null) {
        throw new PaccaError([
          { code: "PACCA_TOOL_MISSING", tool: program, variant },
        ]);
      }

      try {
        return await start(file, program, args, {
          cwd,
          extra,
          forward,
          mode,
        });
      } catch (error) {
        throw new Error(`could not start ${program} in '${cwd}'`, {
          cause: error,
        });
      }
    },
    showTail: (tail: readonly string[]) => {
      if (quiet) {
        stderr.write(tail.map((line) => `${line}\n`).join(""));
      }
    },
  };
};

export type Runner = ReturnType<typeof createRunner>;
