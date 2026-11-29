import { CommanderError } from "@commander-js/extra-typings";
import type { Command, OptionValues } from "@commander-js/extra-typings";

import pkg from "../../package.json" with { type: "json" };

const HEADINGS = {
  changes: "Changes:",
  compose: "Raw compose:",
  reads: "Reads, which change nothing:",
} as const;

export const COMMANDS = [
  {
    group: "reads",
    name: "status",
    summary: "show where links point and the state of each worktree",
  },
  {
    group: "reads",
    name: "ps",
    summary: "show whether the stack runs and where its pages answer",
  },
  {
    group: "reads",
    name: "logs",
    summary: "show the end of each named service's log",
  },
  {
    group: "reads",
    name: "doctor",
    summary: "check everything pacca needs, all at once",
  },
  {
    group: "changes",
    name: "up",
    summary: "sync when asked, build, migrate, and start the stack",
  },
  {
    group: "changes",
    name: "sync",
    summary: "clone or update repositories and point their links",
  },
  {
    group: "changes",
    name: "link",
    summary: "point one link at the checkout of a branch",
  },
  {
    group: "changes",
    name: "install",
    summary: "install each checkout's Node and Python packages",
  },
  {
    group: "changes",
    name: "migrate",
    summary: "bring every database schema up to date",
  },
  {
    group: "changes",
    name: "down",
    summary: "stop the stack and keep its volumes",
  },
  {
    group: "changes",
    name: "setup",
    summary: "save the workspace and write a launcher",
  },
  {
    group: "compose",
    name: "compose",
    summary: "run `docker compose` on this stack",
  },
] as const satisfies readonly {
  readonly group: keyof typeof HEADINGS;
  readonly name: string;
  readonly summary: string;
}[];

export type CommandName = (typeof COMMANDS)[number]["name"];

export interface Globals {
  readonly json: boolean;
  readonly quiet: boolean;
  readonly workspace: string | null;
}

export type Run = (
  command: CommandName,
  globals: Globals
) => Promise<void> | void;

export const VERSION_REQUESTED = "pacca.version";

export const withGlobalOptions = <
  Args extends unknown[],
  Opts extends OptionValues,
  GlobalOpts extends OptionValues,
>(
  command: Command<Args, Opts, GlobalOpts>
) =>
  command
    .option("-C, --workspace <dir>", "use the workspace in <dir>")
    .option("--json", "print the result as one JSON document")
    .option("-q, --quiet", "leave out step headers, notes, and child output")
    .option("--version", "print pacca's version")
    .on("option:version", () => {
      throw new CommanderError(0, VERSION_REQUESTED, pkg.version);
    });

const globalsOf = ({
  json,
  quiet,
  workspace,
}: {
  readonly json?: true | undefined;
  readonly quiet?: true | undefined;
  readonly workspace?: string | undefined;
}) =>
  ({
    json: json === true,
    quiet: quiet === true,
    workspace: workspace ?? null,
  }) satisfies Globals;

export const addCommands = (
  program: ReturnType<typeof withGlobalOptions<[], OptionValues, OptionValues>>,
  run: Run
) => {
  for (const { group, name, summary } of COMMANDS) {
    const command = program
      .command(name)
      .summary(summary)
      .helpGroup(HEADINGS[group]);

    if (name === "compose") {
      command.action(async () => {
        if (program.opts().json === true) {
          command.error(
            "option '--json' does not work with `compose`, which prints docker compose's own output"
          );
        }

        await run(name, globalsOf(program.opts()));
      });
    } else {
      withGlobalOptions(command).action(async (options) => {
        await run(name, globalsOf({ ...program.opts(), ...options }));
      });
    }
  }

  withGlobalOptions(
    program
      .command("help", { hidden: true })
      .argument("[command]")
      .summary("show the help for pacca or for one command")
  ).action((name) => {
    if (name === undefined) {
      program.outputHelp();

      return;
    }

    const command = program.commands.find(
      (subcommand) => subcommand.name() === name
    );

    if (command === undefined) {
      program.error(`unknown command '${name}'`, {
        code: "commander.unknownCommand",
      });
    }

    command.outputHelp();
  });
};
