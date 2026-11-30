import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { Writable } from "node:stream";
import { setTimeout as sleep } from "node:timers/promises";

import { describe, expect, it, onTestFinished, vi } from "vite-plus/test";

import type { StopCause } from "../domain/exit.ts";
import { STOPPING } from "../domain/stop.ts";
import { createChildren, createRunner } from "./run.ts";
import { createStopper } from "./stop.ts";

const WAITING = { interval: 20, timeout: 5000 };

const LOOP = "while :; do [ -e ctrl-c ] && kill -INT $$; /bin/sleep 0.05; done";

const STOPS = `trap 'echo TERM >> signals; exit 1' TERM; : > started; ${LOOP}`;

const WILL_NOT_STOP = `trap 'echo TERM >> signals' TERM; : > started; ${LOOP}`;

const OWNS_TERMINAL = `trap 'exit 3' INT; trap 'echo TERM >> signals; exit 4' TERM; : > started; ${LOOP}`;

const waitFor = async (check: () => void) => {
  await vi.waitFor(check, WAITING);
};

const setUp = (script: string) => {
  const root = realpathSync(mkdtempSync(path.join(tmpdir(), "pacca-stop-")));
  const bin = path.join(root, "bin");
  const program = path.join(bin, "git");
  const events: string[] = [];
  const said: string[] = [];

  onTestFinished(() => {
    rmSync(root, { force: true, recursive: true });
  });

  mkdirSync(bin);
  writeFileSync(program, `#!/bin/sh\n${script}\n`);
  chmodSync(program, 0o755);

  const children = createChildren();

  const sink = new Writable({
    write: (chunk: Buffer, _encoding, done) => {
      said.push(chunk.toString("utf-8"));
      done();
    },
  });

  const runner = createRunner({
    children,
    env: { PATH: bin },
    quiet: true,
    stderr: sink,
  });

  const stopper = createStopper({
    children,
    exit: (status) => {
      events.push(`exit ${status}`);
    },
    stderr: sink,
    stdout: sink,
  });

  stopper.hold({
    release: () => {
      events.push("release");
    },
  });

  const at = (name: string) => path.join(root, name);

  const start = (ownsTerminal = false) => {
    let settled = false;

    const mark = () => {
      settled = true;
    };

    void runner
      .run("git", [], { ownsTerminal, cwd: root, variant: "up" })
      .then(mark)
      .catch(mark);

    return { settled: () => settled };
  };

  const signals = () =>
    existsSync(at("signals")) ? readFileSync(at("signals"), "utf-8") : "";

  const started = async () => {
    await waitFor(() => {
      expect(existsSync(at("started"))).toBeTruthy();
    });
  };

  return {
    at,
    children,
    events,
    said,
    signals,
    start,
    started,
    stopper,
  };
};

describe(createStopper, () => {
  it.each([
    { cause: "SIGINT", status: 130 },
    { cause: "SIGTERM", status: 143 },
  ] as const)(
    "on the first $cause, says so, stops each child, waits, releases the lock, and exits $status, never handing the child's end back",
    async ({ cause, status }) => {
      const { events, said, signals, start, started, stopper } = setUp(STOPS);

      const { settled } = start();

      await started();
      stopper.stop(cause);

      await waitFor(() => {
        expect(events).toStrictEqual(["release", `exit ${status}`]);
      });

      expect({
        said: said.join(""),
        settled: settled(),
        signals: signals(),
      }).toStrictEqual({
        said: `${STOPPING}\n`,
        settled: false,
        signals: "TERM\n",
      });
    }
  );

  it("waits for a child that will not stop, holding the lock, and on a second signal kills it and exits at once", async () => {
    const { children, events, signals, start, started, stopper } =
      setUp(WILL_NOT_STOP);

    start();
    await started();
    stopper.stop("SIGINT");

    await waitFor(() => {
      expect(signals()).toBe("TERM\n");
    });

    const waited = [...events];

    stopper.stop("SIGINT");

    const atOnce = [...events];

    await children.idle();

    expect({ atOnce, waited }).toStrictEqual({
      atOnce: ["release", "exit 130"],
      waited: [],
    });
  });

  it("releases everything it holds, last held first, when it winds down", async () => {
    const { events, start, started, stopper } = setUp(STOPS);

    stopper.hold({
      release: () => {
        events.push("release later");
      },
    });

    start();
    await started();
    stopper.stop("SIGTERM");

    await waitFor(() => {
      expect(events).toStrictEqual(["release later", "release", "exit 143"]);
    });
  });

  it("releases everything it holds, last held first, when it exits at once", async () => {
    const { children, events, signals, start, started, stopper } =
      setUp(WILL_NOT_STOP);

    stopper.hold({
      release: () => {
        events.push("release later");
      },
    });

    start();
    await started();
    stopper.stop("SIGINT");

    await waitFor(() => {
      expect(signals()).toBe("TERM\n");
    });

    stopper.stop("SIGINT");

    const atOnce = [...events];

    await children.idle();

    expect(atOnce).toStrictEqual(["release later", "release", "exit 130"]);
  });

  it("lets what it wrote reach stdout and stderr before it exits", async () => {
    const said: string[] = [];
    const heard: string[] = [];

    const slow = new Writable({
      write: (chunk: Buffer, _encoding, done) => {
        setImmediate(() => {
          said.push(chunk.toString("utf-8"));
          done();
        });
      },
    });

    const stopper = createStopper({
      children: createChildren(),
      exit: () => {
        heard.push(said.join(""));
      },
      stderr: slow,
      stdout: slow,
    });

    stopper.stop("SIGINT");

    await waitFor(() => {
      expect(heard).toHaveLength(1);
    });

    expect(heard).toStrictEqual([`${STOPPING}\n`]);
  });

  it("starts no child once it is stopping", async () => {
    const { at, events, start, stopper } = setUp(": > ran");

    stopper.stop("SIGTERM");

    await waitFor(() => {
      expect(events).toStrictEqual(["release", "exit 143"]);
    });

    const { settled } = start();

    // oxlint-disable-next-line landmines-testing/no-fixed-sleep -- a child that never starts sends no signal to wait for; this bounds how long a wrongly started one would take to write its file
    await sleep(300);

    expect({ ran: existsSync(at("ran")), settled: settled() }).toStrictEqual({
      ran: false,
      settled: false,
    });
  });

  it("stops each child without a word when stdout's reader goes away, and exits 141", async () => {
    const { events, said, signals, start, started, stopper } = setUp(STOPS);

    start();
    await started();
    stopper.stop("stdout-closed");

    await waitFor(() => {
      expect(events).toStrictEqual(["release", "exit 141"]);
    });

    expect({ said: said.join(""), signals: signals() }).toStrictEqual({
      said: "",
      signals: "TERM\n",
    });
  });

  it("sends nothing of its own on SIGINT to a child that owns the terminal, and exits with the child's status once the Ctrl-C reaches it", async () => {
    const { at, events, said, signals, start, started, stopper } =
      setUp(OWNS_TERMINAL);

    start(true);
    await started();
    stopper.stop("SIGINT");
    writeFileSync(at("ctrl-c"), "");

    await waitFor(() => {
      expect(events).toStrictEqual(["release", "exit 3"]);
    });

    expect({ said: said.join(""), signals: signals() }).toStrictEqual({
      said: "",
      signals: "",
    });
  });

  it.each<{ readonly cause: StopCause; readonly status: number }>([
    { cause: "SIGTERM", status: 4 },
    { cause: "stdout-closed", status: 141 },
  ])(
    "passes $cause on to a child that owns the terminal as SIGTERM, and exits $status",
    async ({ cause, status }) => {
      const { events, said, signals, start, started, stopper } =
        setUp(OWNS_TERMINAL);

      start(true);
      await started();
      stopper.stop(cause);

      await waitFor(() => {
        expect(events).toStrictEqual(["release", `exit ${status}`]);
      });

      expect({ said: said.join(""), signals: signals() }).toStrictEqual({
        said: "",
        signals: "TERM\n",
      });
    }
  );
});
