import { stripVTControlCharacters } from "node:util";

import { describe, expect, it } from "vite-plus/test";

import { pacca } from "../support/helpers.ts";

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

const topLevelHelp = () => pacca(["--help"]).stdout;

describe("the top-level help", () => {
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
      section(topLevelHelp(), heading)?.map((line) => line.trim().split(" ")[0])
    ).toStrictEqual(commands);
  });

  it("lists every repository by its full and short name", () => {
    expect(
      section(
        topLevelHelp(),
        "Repositories, each by its full or short name:"
      )?.map((line) => line.trim().split(/\s+/u))
    ).toStrictEqual(
      [
        "control-plane",
        "infrastructure",
        "cortex-api",
        "cortex-ui",
        "synapse-api",
        "synapse-ui",
        "connector-work-items",
        "connector-code",
        "connector-notifications",
        "connector-inference",
        "requirements",
        "container-orchestrator",
        "agent-runner",
      ].map((name) => [`pacca-${name}`, name])
    );
  });

  it("lists every variable with its default", () => {
    const lines = section(topLevelHelp(), "Variables:") ?? [];

    expect({
      defaults: lines.flatMap((line) =>
        line.trim().startsWith("default: ")
          ? [line.trim().slice("default: ".length)]
          : []
      ),
      names: lines.flatMap((line) =>
        /^ {2}\S/u.test(line) ? line.trim().split(" ", 1) : []
      ),
    }).toStrictEqual({
      defaults: [
        "none",
        "dev",
        "main",
        "none",
        "EMIDS-Data-AI-Engineering",
        "0",
        "8 to fetch, 3 to install",
        "pacca-control-plane",
      ],
      names: [
        "PACCA_WORKSPACE",
        "PACCA_BRANCH",
        "PACCA_FALLBACK_BRANCH",
        "PACCA_USE",
        "PACCA_GITHUB_ORG",
        "PACCA_SKIP_RUNNER_IMAGE",
        "PACCA_JOBS",
        "COMPOSE_PROJECT_NAME",
      ],
    });
  });

  it("lists every exit status", () => {
    expect(
      section(topLevelHelp(), "Exit statuses:")?.map(
        (line) => line.trim().split(" ")[0]
      )
    ).toStrictEqual(["0", "1", "2", "75", "130", "141", "143"]);
  });

  it("says that --json exists and that the README shows each result", () => {
    expect(section(topLevelHelp(), "JSON:")?.join(" ")).toMatch(
      /--json.*README\.md/u
    );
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
      const { stdout } = pacca([...command, "--help"], { env: COLOUR });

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

  it.each(COMMANDS)(
    "pacca %s --help gives a synopsis, a summary, what it changes, and an example",
    (command) => {
      const help = pacca([command, "--help"]).stdout.trimEnd();

      const [usage, summary] = help.split("\n\n");

      expect(usage).toMatch(new RegExp(`^Usage: pacca ${command} `, "u"));
      expect(summary).toMatch(/^[a-z][^\n]+$/u);
      expect(section(help, "What it changes:")?.length).toBeGreaterThan(0);
      expect(section(help, "Example:")).toHaveLength(1);
      expect(section(help, "Example:")?.[0]).toMatch(
        new RegExp(`^  pacca ${command}( |$)`, "u")
      );
    }
  );

  it.each(COMMANDS)(
    "pacca help %s prints the same help as pacca %s --help",
    (command) => {
      expect(pacca(["help", command])).toStrictEqual(
        pacca([command, "--help"])
      );
    }
  );

  it("pacca up --help lists its own options, then the global ones", () => {
    const help = pacca(["up", "--help"]).stdout;

    const flags = (heading: string) =>
      section(help, heading)
        ?.filter((line) => line.startsWith("  -"))
        .map((line) => line.trim().split(/[ ,]/u)[0]);

    expect(
      help
        .split("\n")
        .filter((line) => line === "Options:" || line === "Global options:")
    ).toStrictEqual(["Options:", "Global options:"]);
    expect([flags("Options:"), flags("Global options:")]).toStrictEqual([
      ["--sync", "--use", "--jobs"],
      ["-C", "--json", "-q", "--version", "-h"],
    ]);
  });

  it("gives compose its own synopsis and no global options, since they go before its name", () => {
    const help = pacca(["compose", "--help"]).stdout;

    expect(help.split("\n", 1)[0]).toBe("Usage: pacca compose [--] <args...>");
    expect(section(help, "Options:")).toStrictEqual([
      "  -h, --help  show this help, when it is the only argument",
    ]);
    expect(help).not.toContain("Global options:");
  });

  it("shows compose's help for -h alone as for --help", () => {
    expect(pacca(["compose", "-h"])).toStrictEqual(
      pacca(["compose", "--help"])
    );
  });

  it("says how compose's arguments are read, when the lock is taken, and how to see compose's own help", () => {
    const help = pacca(["compose", "--help"]).stdout;

    const text = (heading: string) =>
      section(help, heading)
        ?.map((line) => line.trim())
        .join(" ");

    expect(text("When it takes the workspace lock:")).toContain(
      "config, events, exec, images, logs, ls, port, ps, top, or version"
    );
    expect(text("How pacca reads the arguments:")).toContain(
      "adds --no-env-resolution after the first argument that is exactly `config`"
    );
    expect(text("What pacca runs:")).toContain("`pacca compose -- --help`");
  });

  it("has no colour through a pipe", () => {
    expect(pacca(["--help"]).stdout).not.toContain("\u001B");
  });

  it("is bold on stderr where only stderr has colour", () => {
    expect(pacca([], { env: COLOUR }).stderr.split("\n", 1)[0]).toBe(
      `${BOLD_ON}Usage:${BOLD_OFF} pacca [options] [command]`
    );
  });
});
