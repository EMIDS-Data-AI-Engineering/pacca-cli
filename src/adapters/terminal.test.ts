import * as fc from "fast-check";
import { describe, expect, it } from "vite-plus/test";

import {
  boldWhereColoured,
  colourLevel,
  hasColour,
  streamStyles,
  stylesFor,
} from "./terminal.ts";

describe(colourLevel, () => {
  it.each([
    {
      env: { FORCE_COLOR: "3", NO_COLOR: "1", TERM: "xterm" },
      isTTY: true,
      level: "off",
      why: "NO_COLOR wins over FORCE_COLOR",
    },
    {
      env: { NO_COLOR: "", TERM: "xterm" },
      isTTY: true,
      level: "ansi16",
      why: "an empty NO_COLOR counts as unset",
    },
    {
      env: { FORCE_COLOR: "1", TERM: "xterm-256color" },
      isTTY: false,
      level: "ansi256",
      why: "FORCE_COLOR colours a pipe at the advertised level",
    },
    {
      env: { FORCE_COLOR: "", TERM: "xterm" },
      isTTY: false,
      level: "ansi16",
      why: "an empty FORCE_COLOR still forces colour",
    },
    {
      env: { FORCE_COLOR: "0", TERM: "xterm" },
      isTTY: true,
      level: "off",
      why: "FORCE_COLOR=0 turns colour off",
    },
    {
      env: { FORCE_COLOR: "false", TERM: "xterm" },
      isTTY: true,
      level: "off",
      why: "FORCE_COLOR=false turns colour off",
    },
    {
      env: { FORCE_COLOR: "2" },
      isTTY: false,
      level: "ansi256",
      why: "FORCE_COLOR=2 means 256 colours",
    },
    {
      env: { FORCE_COLOR: "3" },
      isTTY: false,
      level: "truecolor",
      why: "FORCE_COLOR=3 means truecolor",
    },
    {
      env: { TERM: "xterm-256color" },
      isTTY: false,
      level: "off",
      why: "a pipe has no colour",
    },
    {
      env: { TERM: "dumb" },
      isTTY: true,
      level: "off",
      why: "a dumb terminal has no colour",
    },
    {
      env: {},
      isTTY: true,
      level: "ansi16",
      why: "a terminal with no TERM has 16 colours",
    },
    {
      env: { TERM: "xterm" },
      isTTY: true,
      level: "ansi16",
      why: "a plain terminal has 16 colours",
    },
    {
      env: { TERM: "xterm-256color" },
      isTTY: true,
      level: "ansi256",
      why: "a TERM with 256 in it has 256 colours",
    },
    {
      env: { COLORTERM: "truecolor", TERM: "xterm" },
      isTTY: true,
      level: "truecolor",
      why: "COLORTERM=truecolor means truecolor",
    },
    {
      env: { COLORTERM: "24bit", TERM: "xterm" },
      isTTY: true,
      level: "truecolor",
      why: "COLORTERM=24bit means truecolor",
    },
  ] as const)("$level: $why", ({ env, isTTY, level }) => {
    expect(colourLevel(env, isTTY)).toBe(level);
  });

  it("takes any other FORCE_COLOR value as the level the terminal advertises", () => {
    fc.assert(
      fc.property(
        fc
          .oneof(
            fc.string(),
            fc.constantFrom("1", "true", "__proto__", "constructor", "toString")
          )
          .filter((force) => !["0", "2", "3", "false"].includes(force)),
        (force) => {
          expect(
            colourLevel({ FORCE_COLOR: force, TERM: "xterm-256color" }, false)
          ).toBe("ansi256");
        }
      )
    );
  });
});

describe(stylesFor, () => {
  it.each([
    { code: "36", level: "ansi16" },
    { code: "38;5;30", level: "ansi256" },
    { code: "38;2;8;145;132", level: "truecolor" },
  ] as const)("writes Pacca teal as $code at $level", ({ code, level }) => {
    expect(stylesFor(level).teal("==>")).toBe(`\u001B[${code}m==>\u001B[39m`);
  });

  it.each([
    { close: 22, open: 1, style: "bold" },
    { close: 22, open: 2, style: "dim" },
    { close: 39, open: 32, style: "green" },
    { close: 39, open: 35, style: "magenta" },
    { close: 39, open: 31, style: "red" },
    { close: 39, open: 33, style: "yellow" },
  ] as const)(
    "writes $style whatever Node's own checks of the stream would say",
    ({ close, open, style }) => {
      expect(stylesFor("ansi16")[style]("text")).toBe(
        `\u001B[${String(open)}mtext\u001B[${String(close)}m`
      );
    }
  );

  it("leaves text as it is when colour is off", () => {
    const styles = stylesFor("off");

    expect(Object.values(styles).map((style) => style("text"))).toStrictEqual(
      Object.keys(styles).map(() => "text")
    );
  });
});

describe(streamStyles, () => {
  it("judges each stream by whether it is a terminal", () => {
    const env = { TERM: "xterm" };

    expect({
      pipe: streamStyles(env, { isTTY: false }).red("failed"),
      terminal: streamStyles(env, { isTTY: true }).red("failed"),
    }).toStrictEqual({
      pipe: "failed",
      terminal: "\u001B[31mfailed\u001B[39m",
    });
  });
});

describe(hasColour, () => {
  it.each([
    { env: {}, has: true, isTTY: true },
    { env: {}, has: false, isTTY: false },
    { env: { NO_COLOR: "1" }, has: false, isTTY: true },
    { env: { FORCE_COLOR: "1" }, has: true, isTTY: false },
  ])(
    "is $has for $env on a stream whose isTTY is $isTTY",
    ({ env, has, isTTY }) => {
      expect(hasColour(env, { isTTY })).toBe(has);
    }
  );
});

describe(boldWhereColoured, () => {
  it("makes text bold whatever the environment, for commander to strip where a stream has no colour", () => {
    expect(boldWhereColoured("Usage:")).toBe("\u001B[1mUsage:\u001B[22m");
  });
});
