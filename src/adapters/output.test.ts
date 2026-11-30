import { PassThrough } from "node:stream";

import { describe, expect, it } from "vite-plus/test";

import { watchPipes } from "./output.ts";

describe(watchPipes, () => {
  it("passes text to stdout until its reader goes away, then drops it", () => {
    const stdout = new PassThrough({ encoding: "utf-8" });
    const closed: string[] = [];

    const { toStdout } = watchPipes(
      { stdout, stderr: new PassThrough() },
      () => {
        closed.push("closed");
      }
    );

    toStdout("one\n");
    stdout.emit(
      "error",
      Object.assign(new Error("write EPIPE"), { code: "EPIPE" })
    );
    toStdout("two\n");

    expect({ closed, written: String(stdout.read()) }).toStrictEqual({
      closed: ["closed"],
      written: "one\n",
    });
  });
});
