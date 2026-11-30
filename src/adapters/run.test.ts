import {
  chmodSync,
  mkdirSync,
  mkdtempSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { setImmediate } from "node:timers/promises";

import { describe, expect, it, onTestFinished } from "vite-plus/test";

import { PaccaError } from "../domain/problems.ts";
import type { Env } from "../domain/settings.ts";
import { createChildren, createRunner, findOnPath } from "./run.ts";

const makeRoot = () => {
  const root = realpathSync(mkdtempSync(path.join(tmpdir(), "pacca-run-")));

  onTestFinished(() => {
    rmSync(root, { force: true, recursive: true });
  });

  return root;
};

const makeProgram = (dir: string, name: string, script: string) => {
  const file = path.join(dir, name);

  mkdirSync(dir, { recursive: true });
  writeFileSync(file, `#!/bin/sh\n${script}\n`);
  chmodSync(file, 0o755);

  return file;
};

const runnerIn = (
  root: string,
  script: string,
  {
    env = {},
    quiet = false,
  }: { env?: Record<string, string>; quiet?: boolean } = {}
) => {
  const bin = path.join(root, "bin");
  const written: string[] = [];

  makeProgram(bin, "git", script);

  const runner = createRunner({
    quiet,
    children: createChildren(),
    env: { ...env, PATH: bin },
    stderr: {
      write: (text: string | Uint8Array) => {
        written.push(String(text));

        return true;
      },
    },
  });

  return { runner, written };
};

const runnerOn = (searchPath: string) =>
  createRunner({
    children: createChildren(),
    env: { PATH: searchPath },
    quiet: false,
    stderr: { write: () => true },
  });

const AS_STATUS = { variant: "status" } as const;

const lettersOf = (text: string) => text.split("").toSorted().join("");

const GIT_MISSING = [
  { code: "PACCA_TOOL_MISSING", repos: [], tool: "git", variant: "status" },
];

describe(createRunner, () => {
  it("passes each argument as it is, with no shell between", async () => {
    const root = makeRoot();
    const { runner } = runnerIn(root, 'printf "%s\\n" "$@"');

    await expect(
      runner.run("git", ["a b", "$HOME", "*", ""], { ...AS_STATUS, cwd: root })
    ).resolves.toStrictEqual({
      code: 0,
      signal: null,
      stdout: "a b\n$HOME\n*\n\n",
      tail: [],
    });
  });

  it("returns a failed exit status rather than throwing", async () => {
    const root = makeRoot();
    const { runner } = runnerIn(root, "exit 3");

    await expect(
      runner.run("git", [], { ...AS_STATUS, cwd: root })
    ).resolves.toMatchObject({ code: 3, signal: null });
  });

  it("starts the program in the directory it is given, with the runner's environment", async () => {
    const root = makeRoot();
    const work = path.join(root, "work");

    const { runner } = runnerIn(root, 'pwd; printf "%s\\n" "$PROBE"', {
      env: { PROBE: "from the runner" },
    });

    mkdirSync(work);

    const { stdout } = await runner.run("git", [], { ...AS_STATUS, cwd: work });

    expect(stdout).toBe(`${work}\nfrom the runner\n`);
  });

  it("lays a call's own variables over the runner's environment", async () => {
    const root = makeRoot();

    const { runner } = runnerIn(root, 'printf "%s %s\\n" "$PROBE" "$KEPT"', {
      env: { KEPT: "kept", PROBE: "from the runner" },
    });

    const { stdout } = await runner.run("git", [], {
      ...AS_STATUS,
      cwd: root,
      env: { PROBE: "from the call" },
    });

    expect(stdout).toBe("from the call kept\n");
  });

  it("passes on no PACCA_<X>_DIR variable from its environment, while a call may set one", async () => {
    const root = makeRoot();

    const { runner } = runnerIn(
      root,
      'printf "%s|%s|%s|%s\\n" "$PACCA_CORTEX_API_DIR" "$PACCA_NOBODY_DIR" "$PACCA_CORTEX_UI_DIR" "$PACCA_WORKSPACE"',
      {
        env: {
          PACCA_CORTEX_API_DIR: "/from/the/shell",
          PACCA_CORTEX_UI_DIR: "/from/the/shell/too",
          PACCA_NOBODY_DIR: "/nobody",
          PACCA_WORKSPACE: "/kept",
        },
      }
    );

    const { stdout } = await runner.run("git", [], {
      ...AS_STATUS,
      cwd: root,
      env: { PACCA_CORTEX_UI_DIR: "/from/the/link" },
    });

    expect(stdout).toBe("||/from/the/link|/kept\n");
  });

  it("hands the child's stdout to forward while the child runs, and returns none of it", async () => {
    const root = makeRoot();
    const seen = path.join(root, "seen");
    const forwarded: string[] = [];

    const { runner } = runnerIn(
      root,
      `echo one; i=0; while [ ! -e '${seen}' ] && [ $i -lt 300 ]; do /bin/sleep 0.01; i=$((i + 1)); done; if [ -e '${seen}' ]; then echo two; else echo 'forward never got one'; fi`
    );

    const { stdout } = await runner.run("git", [], {
      ...AS_STATUS,
      cwd: root,
      stdout: {
        kind: "forward",
        to: (text) => {
          forwarded.push(text);

          if (text.includes("one\n")) {
            writeFileSync(seen, "");
          }
        },
      },
    });

    expect({ stdout, forwarded: forwarded.join("") }).toStrictEqual({
      forwarded: "one\ntwo\n",
      stdout: "",
    });
  });

  it.each([
    { quiet: true, written: ["first\nlast\n"] },
    { quiet: false, written: [] },
  ])(
    "shows a failed child's tail only when quiet kept it off stderr (quiet: $quiet)",
    ({ quiet, written: expected }) => {
      const { runner, written } = runnerIn(makeRoot(), "exit 0", { quiet });

      runner.showTail(["first", "last"]);

      expect(written).toStrictEqual(expected);
    }
  );

  it("passes the child's stderr through, and keeps its last 20 lines", async () => {
    const root = makeRoot();

    const { runner, written } = runnerIn(
      root,
      'i=1; while [ $i -le 25 ]; do echo "line $i" >&2; i=$((i + 1)); done; printf "no newline" >&2'
    );

    const { tail } = await runner.run("git", [], { ...AS_STATUS, cwd: root });
    const lines = Array.from({ length: 25 }, (_, index) => `line ${index + 1}`);

    expect({ tail, written: written.join("") }).toStrictEqual({
      tail: [...lines.slice(-19), "no newline"],
      written: `${lines.join("\n")}\nno newline`,
    });
  });

  it("keeps the last 20 lines when the last one ends with a newline", async () => {
    const root = makeRoot();

    const { runner } = runnerIn(
      root,
      'i=1; while [ $i -le 25 ]; do echo "line $i" >&2; i=$((i + 1)); done'
    );

    const { tail } = await runner.run("git", [], { ...AS_STATUS, cwd: root });

    expect(tail).toStrictEqual(
      Array.from({ length: 20 }, (_, index) => `line ${index + 6}`)
    );
  });

  it("keeps only the last 4096 characters of a line with no newline", async () => {
    const root = makeRoot();
    const { runner } = runnerIn(root, 'printf "%05000d" 0 >&2');

    const { tail } = await runner.run("git", [], { ...AS_STATUS, cwd: root });

    expect(tail).toStrictEqual(["0".repeat(4096)]);
  });

  it("writes none of the child's stderr when quiet, and still keeps its tail", async () => {
    const root = makeRoot();

    const { runner, written } = runnerIn(root, "echo failed >&2; exit 1", {
      quiet: true,
    });

    const { tail } = await runner.run("git", [], { ...AS_STATUS, cwd: root });

    expect({ tail, written }).toStrictEqual({ tail: ["failed"], written: [] });
  });

  it("writes none of a call's stderr when the call keeps it, and still keeps its tail", async () => {
    const root = makeRoot();
    const { runner, written } = runnerIn(root, "echo failed >&2; exit 1");

    const { tail } = await runner.run("git", [], {
      ...AS_STATUS,
      cwd: root,
      stderr: "keep",
    });

    expect({ tail, written }).toStrictEqual({ tail: ["failed"], written: [] });
  });

  it("sends a progress call's stdout to stderr and into the tail, beside its stderr", async () => {
    const root = makeRoot();

    const { runner, written } = runnerIn(
      root,
      "echo resolved; echo warning >&2; printf 'out '; printf 'err ' >&2; echo done; echo late >&2"
    );

    const { stdout, tail } = await runner.run("git", [], {
      ...AS_STATUS,
      cwd: root,
      stdout: { kind: "progress" },
    });

    expect({
      stdout,
      tail: [...tail].toSorted(),
      written: lettersOf(written.join("")),
    }).toStrictEqual({
      stdout: "",
      tail: ["err late", "out done", "resolved", "warning"],
      written: lettersOf("resolved\nwarning\nout err done\nlate\n"),
    });
  });

  it("keeps a quiet progress call's stdout off stderr, and still in the tail", async () => {
    const root = makeRoot();

    const { runner, written } = runnerIn(root, "echo installed; exit 1", {
      quiet: true,
    });

    const { tail } = await runner.run("git", [], {
      ...AS_STATUS,
      cwd: root,
      stdout: { kind: "progress" },
    });

    expect({ tail, written }).toStrictEqual({
      tail: ["installed"],
      written: [],
    });
  });

  it.each([{ quiet: true }, { quiet: false }])(
    "repeats a tail under its heading even when quiet is $quiet",
    ({ quiet }) => {
      const { runner, written } = runnerIn(makeRoot(), "exit 0", { quiet });

      runner.repeatTail("the end of `npm ci`:", ["first", "last"]);

      expect(written).toStrictEqual(["the end of `npm ci`:\nfirst\nlast\n"]);
    }
  );

  it("gives the child the program's name as argv[0], as a PATH lookup does", async () => {
    const root = makeRoot();
    const bin = path.join(root, "bin");

    mkdirSync(bin);
    symlinkSync("/bin/sh", path.join(bin, "git"));

    const { stdout } = await runnerOn(bin).run(
      "git",
      ["-c", 'printf %s "$0"'],
      { ...AS_STATUS, cwd: root }
    );

    expect(stdout).toBe("git");
  });

  it("finds a program on the runner's PATH, as run looks it up", async () => {
    const root = makeRoot();
    const bin = path.join(root, "bin");

    makeProgram(bin, "git", "");

    await expect(
      Promise.all([
        runnerOn(bin).find("git"),
        runnerOn(path.join(root, "empty")).find("git"),
      ])
    ).resolves.toStrictEqual([path.join(bin, "git"), null]);
  });

  it("reports a program that is not on PATH as PACCA_TOOL_MISSING, naming what needed it", async () => {
    const root = makeRoot();

    const running = runnerOn(path.join(root, "empty")).run("git", ["status"], {
      ...AS_STATUS,
      cwd: root,
    });

    await expect(running).rejects.toBeInstanceOf(PaccaError);
    await expect(running).rejects.toHaveProperty("problems", GIT_MISSING);
  });

  it("never starts a program from the child's directory through an empty or relative PATH entry", async () => {
    const root = makeRoot();
    const work = path.join(root, "work");

    makeProgram(work, "git", "echo from the checkout");

    await expect(
      runnerOn(["", "."].join(path.delimiter)).run("git", [], {
        ...AS_STATUS,
        cwd: work,
      })
    ).rejects.toHaveProperty("problems", GIT_MISSING);
  });

  it.each([
    { cause: "ENOENT", cwd: "missing", name: "a directory that is not there" },
    { cause: "ENOTDIR", cwd: "file", name: "a file" },
  ])(
    "does not call a program missing when its directory is $name",
    async ({ cause, cwd }) => {
      const root = makeRoot();
      const { runner } = runnerIn(root, "exit 0");

      makeProgram(root, "file", "");

      const running = runner.run("git", [], {
        ...AS_STATUS,
        cwd: path.join(root, cwd),
      });

      await expect(running).rejects.not.toBeInstanceOf(PaccaError);
      await expect(running).rejects.toThrow(
        `could not start git in '${path.join(root, cwd)}'`
      );
      await expect(running).rejects.toHaveProperty("cause.code", cause);
    }
  );
});

describe(createChildren, () => {
  it("lets a step that runs no child start before a stop, and never once a stop has begun", async () => {
    const children = createChildren();
    const started: string[] = [];

    const step = async (name: string) => {
      await children.beforeStep();
      started.push(name);
    };

    await step("before");
    children.stop();
    void step("after");
    await setImmediate();

    expect(started).toStrictEqual(["before"]);
  });
});

describe(findOnPath, () => {
  it("takes the first absolute directory on PATH that holds the program as an executable file", async () => {
    const root = makeRoot();
    const relative = path.join(root, "relative");
    const directory = path.join(root, "directory");
    const notExecutable = path.join(root, "not-executable");
    const aFile = path.join(root, "a-file");
    const loop = path.join(root, "loop");
    const first = path.join(root, "first");
    const second = path.join(root, "second");

    makeProgram(relative, "git", "");
    mkdirSync(path.join(directory, "git"), { recursive: true });
    makeProgram(notExecutable, "git", "");
    chmodSync(path.join(notExecutable, "git"), 0o644);
    writeFileSync(aFile, "");
    mkdirSync(loop);
    symlinkSync("git", path.join(loop, "git"));
    makeProgram(first, "git", "");
    makeProgram(second, "git", "");

    const searchPath = [
      path.join(root, "missing"),
      "",
      path.join("../".repeat(64), relative),
      directory,
      notExecutable,
      aFile,
      loop,
      path.join(root, "x".repeat(300)),
      first,
      second,
    ].join(path.delimiter);

    await expect(findOnPath("git", searchPath)).resolves.toBe(
      path.join(first, "git")
    );
  });

  it("finds nothing on a PATH without it, an empty PATH, or no PATH", async () => {
    const noPath: Env = {};

    await expect(
      Promise.all([
        findOnPath("git", "/nowhere"),
        findOnPath("git", ""),
        findOnPath("git", noPath.PATH),
      ])
    ).resolves.toStrictEqual([null, null, null]);
  });
});
