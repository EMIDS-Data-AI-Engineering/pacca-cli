import { stripVTControlCharacters } from "node:util";

import { describe, expect, it } from "vite-plus/test";

import { pacca } from "./pacca.ts";

const COMMANDS = [
  "status",
  "ps",
  "logs",
  "doctor",
  "up",
  "sync",
  "link",
  "install",
  "migrate",
  "down",
  "setup",
  "compose",
];

const COLOUR = { FORCE_COLOR: "1", TERM: "xterm" };

const BOLD_ON = "\u001B[1m";

const BOLD_OFF = "\u001B[22m";

const boldParts = (text: string) =>
  text
    .split(BOLD_ON)
    .slice(1)
    .map((part) => part.slice(0, part.indexOf(BOLD_OFF)));

const section = (help: string, heading: string) =>
  help
    .split("\n\n")
    .find((block) => block.startsWith(`${heading}\n`))
    ?.split("\n")
    .slice(1);

describe("the top-level help", () => {
  const help = pacca(["--help"]).stdout;

  it.each([
    {
      commands: ["status", "ps", "logs", "doctor"],
      heading: "Reads, which change nothing:",
    },
    {
      commands: ["up", "sync", "link", "install", "migrate", "down", "setup"],
      heading: "Changes:",
    },
    { commands: ["compose"], heading: "Raw compose:" },
  ])("lists $heading $commands", ({ commands, heading }) => {
    expect(
      section(help, heading)?.map((line) => line.trim().split(" ")[0])
    ).toStrictEqual(commands);
  });

  it("lists every exit status", () => {
    expect(
      section(help, "Exit statuses:")?.map((line) => line.trim().split(" ")[0])
    ).toStrictEqual(["0", "1", "2", "75", "130", "141", "143"]);
  });

  it("says that --json exists and that the README shows each result", () => {
    expect(section(help, "JSON:")?.join(" ")).toMatch(/--json.*README\.md/u);
  });
});

describe("help", () => {
  it.each([[], ...COMMANDS.map((command) => [command])])(
    "pacca %s --help fits in 80 columns",
    (...command) => {
      const lines = pacca([...command, "--help"]).stdout.split("\n");

      expect(lines.filter((line) => line.length > 80)).toStrictEqual([]);
    }
  );

  it.each([[], ...COMMANDS.map((command) => [command])])(
    "pacca %s --help makes its headings bold and colours nothing else",
    (...command) => {
      const { stdout } = pacca([...command, "--help"], COLOUR);

      const headings = boldParts(stdout);

      const rest = stdout.replaceAll(BOLD_ON, "").replaceAll(BOLD_OFF, "");

      expect({ headings, rest: rest.includes("\u001B") }).toStrictEqual({
        headings: stripVTControlCharacters(stdout)
          .split("\n")
          .filter((line) => /^[A-Z][^:]*:/u.test(line))
          .map((line) => line.slice(0, line.indexOf(":") + 1)),
        rest: false,
      });
    }
  );

  it("has no colour through a pipe", () => {
    expect(pacca(["--help"]).stdout).not.toContain("\u001B");
  });

  it("is bold on stderr where only stderr has colour", () => {
    expect(pacca([], COLOUR).stderr.split("\n", 1)[0]).toBe(
      `${BOLD_ON}Usage:${BOLD_OFF} pacca [options] [command]`
    );
  });
});
