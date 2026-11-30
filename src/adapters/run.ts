import { spawn } from "node:child_process";
import type { ChildProcess } from "node:child_process";
import { once } from "node:events";
import { constants } from "node:fs";
import { access, stat } from "node:fs/promises";
import { constants as system } from "node:os";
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

/** Whether the file is a regular file this process may run. */
export const isExecutableFile = async (file: string) => {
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

  const feed = () => {
    let partial = "";

    return {
      add: (chunk: string) => {
        const parts = `${partial}${chunk}`.split("\n");

        partial = (parts.pop() ?? "").slice(-LONGEST_PARTIAL_LINE);
        lines = [...lines, ...parts].slice(-TAIL_LINES);
      },
      partial: () => partial,
    };
  };

  const stdout = feed();
  const stderr = feed();

  return {
    stderr: stderr.add,
    stdout: stdout.add,
    lines: () =>
      [
        ...lines,
        ...[stdout.partial(), stderr.partial()].filter((rest) => rest !== ""),
      ].slice(-TAIL_LINES),
  };
};

type Writer = Pick<NodeJS.WritableStream, "write">;

const haltForever = async () => {
  await once(new EventTarget(), "never");
};

const childStatus = ({ exitCode, signalCode }: ChildProcess) =>
  exitCode ?? 128 + (signalCode === null ? 0 : system.signals[signalCode]);

const hasExited = ({ exitCode, signalCode }: ChildProcess) =>
  exitCode !== null || signalCode !== null;

/**
 * The children still running. Once `stop` is called, no child starts, and a
 * child that ends never hands its result back, so that no step goes on and
 * nothing reports the stopped child as a failure. `idle` resolves once no
 * child runs, with the exit status of the last child that owned the terminal.
 * A step that runs no child awaits `beforeStep` before it starts, so that it
 * never starts after a stop either.
 */
export const createChildren = () => {
  const running = new Map<ChildProcess, boolean>();
  const events = new EventTarget();
  let stopped = false;
  let terminalStatus: number | null = null;

  return {
    beforeStep: async () => {
      if (stopped) {
        await haltForever();
      }
    },
    idle: async () => {
      if (running.size > 0) {
        await once(events, "idle");
      }

      return terminalStatus;
    },
    isStopped: () => stopped,
    ownsTerminal: () => [...running.values()].includes(true),
    send: (signal: "SIGKILL" | "SIGTERM") => {
      for (const child of running.keys()) {
        if (!hasExited(child)) {
          child.kill(signal);
        }
      }
    },
    stop: () => {
      stopped = true;
    },
    track: async (child: ChildProcess, ownsTerminal: boolean) => {
      running.set(child, ownsTerminal);

      try {
        await once(child, "close");
      } finally {
        running.delete(child);

        if (ownsTerminal) {
          terminalStatus = childStatus(child);
        }

        if (running.size === 0) {
          events.dispatchEvent(new Event("idle"));
        }
      }

      if (stopped) {
        await haltForever();
      }
    },
  };
};

export type Children = ReturnType<typeof createChildren>;

export type CallEnv = Env & { readonly PATH?: never };

type StdoutMode =
  | { readonly kind: "forward"; readonly to: (text: string) => void }
  | { readonly kind: "keep" }
  | { readonly kind: "progress" };

const KEEP_STDOUT: StdoutMode = { kind: "keep" };

type StderrMode = "keep" | "stream";

const withoutCheckoutVariables = (env: Env) =>
  Object.fromEntries(
    Object.entries(env).filter(([name]) => !isCheckoutVariable(name))
  );

export const createRunner = ({
  children,
  env,
  quiet,
  stderr,
}: {
  readonly children: Children;
  readonly env: Env;
  readonly quiet: boolean;
  readonly stderr: Writer;
}) => {
  const passed = withoutCheckoutVariables(env);

  const start = async (
    file: string,
    argv0: string,
    args: readonly string[],
    {
      cwd,
      extra,
      mode,
      out,
      ownsTerminal,
    }: {
      readonly cwd: string;
      readonly extra: CallEnv;
      readonly mode: StderrMode;
      readonly out: StdoutMode;
      readonly ownsTerminal: boolean;
    }
  ) => {
    const child = spawn(file, args, {
      argv0,
      cwd,
      env: { ...passed, ...extra },
      stdio: ["inherit", "pipe", "pipe"],
    });

    const tail = keepTail();
    let stdout = "";

    const shown = (keep: (chunk: string) => void) => (chunk: string) => {
      keep(chunk);

      if (!quiet && mode === "stream") {
        stderr.write(chunk);
      }
    };

    const onStdout =
      out.kind === "progress"
        ? shown(tail.stdout)
        : (chunk: string) => {
            if (out.kind === "forward") {
              out.to(chunk);
            } else {
              stdout += chunk;
            }
          };

    child.stdout.setEncoding("utf-8");
    child.stdout.on("data", onStdout);

    child.stderr.setEncoding("utf-8");
    child.stderr.on("data", shown(tail.stderr));

    await children.track(child, ownsTerminal);

    return {
      stdout,
      code: child.exitCode,
      signal: child.signalCode,
      tail: tail.lines(),
    };
  };

  const guarded = async <Result>(
    name: string,
    cwd: string,
    begin: () => Promise<Result>
  ) => {
    try {
      return await begin();
    } catch (error) {
      if (children.isStopped()) {
        await haltForever();
      }

      throw new Error(`could not start ${name} in '${cwd}'`, {
        cause: error,
      });
    }
  };

  const launch = async <Result>(
    program: Program,
    { cwd, variant }: { readonly cwd: string; readonly variant: Variant },
    begin: (file: string) => Promise<Result>
  ) => {
    await children.beforeStep();

    const file = await findOnPath(program, env.PATH);

    if (file === null) {
      throw new PaccaError([
        { code: "PACCA_TOOL_MISSING", repos: [], tool: program, variant },
      ]);
    }

    return await guarded(program, cwd, async () => await begin(file));
  };

  return {
    attach: async (
      program: Program,
      args: readonly string[],
      {
        cwd,
        variant,
        env: extra = {},
      }: {
        readonly cwd: string;
        readonly variant: Variant;
        readonly env?: CallEnv;
      }
    ) =>
      await launch(program, { cwd, variant }, async (file) => {
        const child = spawn(file, args, {
          cwd,
          env: { ...passed, ...extra },
          argv0: program,
          stdio: "inherit",
        });

        await children.track(child, true);

        return childStatus(child);
      }),
    find: async (program: Program) => await findOnPath(program, env.PATH),
    run: async (
      program: Program,
      args: readonly string[],
      {
        cwd,
        variant,
        env: extra = {},
        ownsTerminal = false,
        stderr: mode = "stream",
        stdout: out = KEEP_STDOUT,
      }: {
        readonly cwd: string;
        readonly variant: Variant;
        readonly env?: CallEnv;
        readonly ownsTerminal?: boolean;
        readonly stderr?: StderrMode;
        readonly stdout?: StdoutMode;
      }
    ) =>
      await launch(
        program,
        { cwd, variant },
        async (file) =>
          await start(file, program, args, {
            cwd,
            extra,
            mode,
            out,
            ownsTerminal,
          })
      ),
    runFile: async (
      file: string,
      args: readonly string[],
      { cwd, env: extra = {} }: { readonly cwd: string; readonly env?: CallEnv }
    ) => {
      await children.beforeStep();

      return await guarded(
        `'${file}'`,
        cwd,
        async () =>
          await start(file, path.basename(file), args, {
            cwd,
            extra,
            mode: "stream",
            out: { kind: "progress" },
            ownsTerminal: false,
          })
      );
    },
    repeatTail: (heading: string, tail: readonly string[]) => {
      stderr.write([heading, ...tail].map((line) => `${line}\n`).join(""));
    },
    showTail: (tail: readonly string[]) => {
      if (quiet) {
        stderr.write(tail.map((line) => `${line}\n`).join(""));
      }
    },
  };
};

export type Runner = ReturnType<typeof createRunner>;
