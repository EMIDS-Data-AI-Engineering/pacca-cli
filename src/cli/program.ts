import { Command, CommanderError } from "@commander-js/extra-typings";
import type { CommandUnknownOpts } from "@commander-js/extra-typings";

import type { Host } from "../adapters/host.ts";
import { watchPipes } from "../adapters/output.ts";
import { streamStyles } from "../adapters/terminal.ts";
import { createCatalog } from "../diagnostics/catalog.ts";
import { describeProblem } from "../diagnostics/report.ts";
import { EXIT_STATUS_BY_STOP } from "../domain/exit.ts";
import { EXIT_STATUS_BY_CODE } from "../domain/problems.ts";
import type { Problem } from "../domain/problems.ts";
import { addCommands, withGlobalOptions } from "./commands.ts";
import type { Run } from "./commands.ts";

const HELP_WIDTH = 80;

const ARGUMENT_LIST = new Intl.ListFormat("en", { type: "conjunction" });

type Writer = Pick<NodeJS.WritableStream, "write">;

export const createProgram = (
  { stderr, stdout }: { readonly stderr: Writer; readonly stdout: Writer },
  run: Run
) => {
  const program = withGlobalOptions(
    new Command("pacca")
      .enablePositionalOptions()
      .exitOverride()
      .showSuggestionAfterError(false)
      .configureOutput({
        getErrHasColors: () => false,
        getErrHelpWidth: () => HELP_WIDTH,
        getOutHasColors: () => false,
        getOutHelpWidth: () => HELP_WIDTH,
        // oxlint-disable-next-line no-empty-function -- commander must print nothing: pacca prints usage errors itself
        outputError: () => {},
        writeErr: (text) => {
          stderr.write(text);
        },
        writeOut: (text) => {
          stdout.write(text);
        },
      })
  );

  addCommands(program, run);

  return program;
};

const notBuilt: Run = (command) => {
  throw new Error(`\`pacca ${command}\` is not built yet`);
};

const unexpectedArguments = ({
  args,
  registeredArguments,
}: Pick<CommandUnknownOpts, "args" | "registeredArguments">) => {
  const extra = args.slice(registeredArguments.length).map((arg) => `'${arg}'`);

  return `unexpected argument${extra.length === 1 ? "" : "s"} ${ARGUMENT_LIST.format(extra)}`;
};

const usageProblem = (
  error: CommanderError,
  program: Pick<CommandUnknownOpts, "args" | "commands" | "registeredArguments">
) => {
  const command = program.commands.find(
    (subcommand) => subcommand.name() === program.args[0]
  );

  return {
    code: "PACCA_USAGE",
    command: command?.name() ?? null,
    detail:
      error.code === "commander.excessArguments"
        ? unexpectedArguments(command ?? program)
        : error.message.replace(/^error: /u, ""),
  } satisfies Problem;
};

const printedHelpOnStderr = (error: CommanderError) =>
  error.code === "commander.help";

export const runCli = async (
  host: Pick<Host, "args" | "env" | "setExitStatus" | "stderr" | "stdout">,
  docsFile: URL
) => {
  watchPipes(host, () => {
    host.setExitStatus(EXIT_STATUS_BY_STOP["stdout-closed"]);
  });

  const program = createProgram(host, notBuilt);

  const report = (problem: Problem) => {
    host.stderr.write(
      `${describeProblem(createCatalog(docsFile), problem, streamStyles(host.env, host.stderr))}\n`
    );
    host.setExitStatus(EXIT_STATUS_BY_CODE[problem.code]);
  };

  try {
    await program.parseAsync(host.args, { from: "user" });
  } catch (error) {
    if (!(error instanceof CommanderError)) {
      report({ cause: error, code: "PACCA_UNEXPECTED" });
    } else if (error.exitCode === 0) {
      host.setExitStatus(0);
    } else if (printedHelpOnStderr(error)) {
      host.setExitStatus(EXIT_STATUS_BY_CODE.PACCA_USAGE);
    } else {
      report(usageProblem(error, program));
    }
  }
};
