import { Command, CommanderError } from "@commander-js/extra-typings";

import pkg from "../../package.json" with { type: "json" };
import type { Host } from "../adapters/host.ts";
import { watchPipes } from "../adapters/output.ts";
import { streamStyles } from "../adapters/terminal.ts";
import { createCatalog } from "../diagnostics/catalog.ts";
import { describeProblem } from "../diagnostics/report.ts";
import { EXIT_STATUS_BY_STOP } from "../domain/exit.ts";
import { EXIT_STATUS_BY_CODE } from "../domain/problems.ts";
import type { Problem } from "../domain/problems.ts";

const HELP_WIDTH = 80;

const PRINTED_BY_COMMANDER = new Set([
  "commander.helpDisplayed",
  "commander.version",
]);

const createProgram = ({ stderr, stdout }: Pick<Host, "stderr" | "stdout">) =>
  new Command("pacca")
    .version(pkg.version)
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
    });

const problemFrom = (cause: unknown) =>
  cause instanceof CommanderError
    ? ({
        code: "PACCA_USAGE",
        detail: cause.message.replace(/^error: /u, ""),
      } satisfies Problem)
    : ({ cause, code: "PACCA_UNEXPECTED" } satisfies Problem);

export const runCli = async (
  host: Pick<Host, "args" | "env" | "setExitStatus" | "stderr" | "stdout">,
  docsFile: URL
) => {
  watchPipes(host, () => {
    host.setExitStatus(EXIT_STATUS_BY_STOP["stdout-closed"]);
  });

  try {
    await createProgram(host).parseAsync(host.args, { from: "user" });
  } catch (error) {
    if (
      error instanceof CommanderError &&
      PRINTED_BY_COMMANDER.has(error.code)
    ) {
      host.setExitStatus(0);

      return;
    }

    const problem = problemFrom(error);

    host.stderr.write(
      `${describeProblem(createCatalog(docsFile), problem, streamStyles(host.env, host.stderr))}\n`
    );
    host.setExitStatus(EXIT_STATUS_BY_CODE[problem.code]);
  }
};
