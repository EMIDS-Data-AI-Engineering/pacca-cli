import type {
  CommanderError,
  CommandUnknownOpts,
} from "@commander-js/extra-typings";

import type { Problem } from "../domain/problems.ts";

const ARGUMENT_LIST = new Intl.ListFormat("en", { type: "conjunction" });

const unexpectedArguments = ({
  args,
  registeredArguments,
}: Pick<CommandUnknownOpts, "args" | "registeredArguments">) => {
  const extra = args.slice(registeredArguments.length).map((arg) => `'${arg}'`);

  return `unexpected argument${extra.length === 1 ? "" : "s"} ${ARGUMENT_LIST.format(extra)}`;
};

export const usageProblem = (
  error: CommanderError,
  program: Pick<CommandUnknownOpts, "args" | "commands" | "registeredArguments">
) => {
  const command = program.commands.find(
    (subcommand) => subcommand.name() === program.args[0]
  );

  return {
    code: "PACCA_USAGE",
    command:
      error.code === "commander.unknownCommand"
        ? null
        : (command?.name() ?? null),
    detail:
      error.code === "commander.excessArguments"
        ? unexpectedArguments(command ?? program)
        : error.message.replace(/^error: /u, ""),
  } satisfies Problem;
};

export const NO_COMMAND = {
  code: "PACCA_USAGE",
  command: null,
  detail: "no command given",
} as const satisfies Problem;
