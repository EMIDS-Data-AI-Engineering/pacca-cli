import { describe, expect, it } from "vite-plus/test";

import { readComposeArgs, refusalText } from "./compose-args.ts";

const run = (
  args: readonly string[],
  { lock = true, needsDaemon = true } = {}
) => ({ kind: "run", request: { args, lock, needsDaemon } });

const refused = (
  flag: string,
  name: string,
  unknown: string | null = null
) => ({
  flag,
  name,
  unknown,
  kind: "refused",
});

describe(readComposeArgs, () => {
  it.each([
    { raw: ["--help"], expected: { kind: "help" } },
    { raw: ["-h"], expected: { kind: "help" } },
    {
      raw: ["--", "--help"],
      expected: run(["--help"], { lock: false, needsDaemon: false }),
    },
    { raw: ["up", "--help"], expected: run(["up", "--help"]) },
    {
      raw: ["--dry-run", "up", "--help"],
      expected: run(["--dry-run", "up", "--help"]),
    },
  ])("reads $raw as $expected.kind", ({ expected, raw }) => {
    expect(readComposeArgs(raw)).toStrictEqual(expected);
  });

  it.each([{ raw: [] }, { raw: ["--"] }])("calls $raw empty", ({ raw }) => {
    expect(readComposeArgs(raw)).toStrictEqual({ kind: "empty" });
  });

  it.each([
    { raw: ["ps"], lock: false, needsDaemon: true },
    { raw: ["exec", "backend", "sh"], lock: false, needsDaemon: true },
    { raw: ["version"], lock: false, needsDaemon: false },
    { raw: ["up", "-d"], lock: true, needsDaemon: true },
    { raw: ["down"], lock: true, needsDaemon: true },
    { raw: ["--profile", "x", "up"], lock: true, needsDaemon: true },
    { raw: ["--profile", "ps", "up"], lock: true, needsDaemon: true },
    { raw: ["--profile=x", "ps"], lock: false, needsDaemon: true },
    { raw: ["--ansi", "never", "ps"], lock: false, needsDaemon: true },
    { raw: ["--dry-run", "ps"], lock: false, needsDaemon: true },
    { raw: ["-h", "ps"], lock: false, needsDaemon: true },
    { raw: ["--profile"], lock: false, needsDaemon: false },
    { raw: ["--dry-run"], lock: false, needsDaemon: false },
  ])("takes the lock for $raw: $lock", ({ lock, needsDaemon, raw }) => {
    expect(readComposeArgs(raw)).toStrictEqual(run(raw, { lock, needsDaemon }));
  });

  it("drops one leading -- and keeps the rest as it is", () => {
    expect(readComposeArgs(["--", "--", "ps"])).toStrictEqual(
      run(["--", "ps"])
    );
  });

  it.each([
    { raw: ["-f", "other.yml", "ps"], flag: "-f", name: "--file" },
    { raw: ["--file", "other.yml", "ps"], flag: "--file", name: "--file" },
    {
      raw: ["--file=other.yml", "ps"],
      flag: "--file=other.yml",
      name: "--file",
    },
    { raw: ["-fother.yml", "ps"], flag: "-fother.yml", name: "--file" },
    { raw: ["-f=other.yml", "ps"], flag: "-f=other.yml", name: "--file" },
    { raw: ["-p", "x", "ps"], flag: "-p", name: "--project-name" },
    {
      raw: ["--project-name=x", "ps"],
      flag: "--project-name=x",
      name: "--project-name",
    },
    { raw: ["-hp", "x", "ps"], flag: "-hp", name: "--project-name" },
    {
      raw: ["--profile", "x", "-p", "y", "up"],
      flag: "-p",
      name: "--project-name",
    },
  ])("refuses $flag before the subcommand", ({ flag, name, raw }) => {
    expect(readComposeArgs(raw)).toStrictEqual(refused(flag, name));
  });

  it.each([
    { raw: ["run", "-p", "8080:80", "backend"], lock: true },
    { raw: ["logs", "-f", "backend"], lock: false },
    { raw: ["--profile", "-p", "up"], lock: true },
  ])(
    "passes $raw on, -p and -f there being the subcommand's own or a value",
    ({ lock, raw }) => {
      expect(readComposeArgs(raw)).toStrictEqual(run(raw, { lock }));
    }
  );

  it.each([
    {
      raw: ["--weird", "run", "-p", "8080:80", "backend"],
      expected: refused("-p", "--project-name", "--weird"),
    },
    {
      raw: ["--weird", "logs", "--file=x"],
      expected: refused("--file=x", "--file", "--weird"),
    },
    {
      raw: ["-x", "ps", "-f", "x"],
      expected: refused("-f", "--file", "-x"),
    },
    {
      raw: ["--dry-run", "--", "-p", "x", "ps"],
      expected: refused("-p", "--project-name", "--"),
    },
  ])(
    "refuses $expected.flag anywhere after $expected.unknown, which it does not know",
    ({ expected, raw }) => {
      expect(readComposeArgs(raw)).toStrictEqual(expected);
    }
  );

  it.each([
    { raw: ["--weird", "ps"], args: ["--weird", "ps"] },
    {
      raw: ["--weird", "config"],
      args: ["--weird", "config", "--no-env-resolution"],
    },
    { raw: ["-x", "-y", "top"], args: ["-x", "-y", "top"] },
  ])(
    "takes the lock and the daemon check when it cannot tell the subcommand, for $raw",
    ({ args, raw }) => {
      expect(readComposeArgs(raw)).toStrictEqual(run(args));
    }
  );

  it.each([
    { raw: ["config"], args: ["config", "--no-env-resolution"] },
    {
      raw: ["config", "--format", "json"],
      args: ["config", "--no-env-resolution", "--format", "json"],
    },
    {
      raw: ["--ansi", "never", "config", "backend"],
      args: ["--ansi", "never", "config", "--no-env-resolution", "backend"],
    },
    {
      raw: ["config", "--no-env-resolution"],
      args: ["config", "--no-env-resolution"],
    },
    {
      raw: ["config", "--", "--no-env-resolution"],
      args: ["config", "--no-env-resolution", "--", "--no-env-resolution"],
    },
  ])(
    "adds --no-env-resolution after config once, for $raw",
    ({ args, raw }) => {
      expect(readComposeArgs(raw)).toStrictEqual(
        run(args, { lock: false, needsDaemon: false })
      );
    }
  );

  it("adds nothing to a subcommand that is not config, though an argument is", () => {
    expect(readComposeArgs(["exec", "backend", "config"])).toStrictEqual(
      run(["exec", "backend", "config"], { lock: false })
    );
  });
});

describe(refusalText, () => {
  it.each([
    {
      raw: ["-f", "other.yml", "ps"],
      text: "option '-f' (--file) is refused before the subcommand, since pacca passes the stack's compose file and project itself",
    },
    {
      raw: ["--project-name=x", "ps"],
      text: "option '--project-name=x' is refused before the subcommand, since pacca passes the stack's compose file and project itself",
    },
    {
      raw: ["--weird", "run", "-p", "8080:80", "backend"],
      text: "option '-p' (--project-name) is refused, since pacca passes the stack's compose file and project itself, and after '--weird' it cannot tell which argument is the subcommand",
    },
  ])("words the refusal of $raw", ({ raw, text }) => {
    const read = readComposeArgs(raw);

    expect(read.kind === "refused" ? refusalText(read) : read).toBe(text);
  });
});
