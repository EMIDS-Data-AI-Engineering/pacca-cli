import { Command, CommanderError } from "@commander-js/extra-typings";

import pkg from "../../package.json" with { type: "json" };
import type { Host } from "../adapters/host.ts";
import { onStdoutClosed } from "../adapters/output.ts";
import { streamStyles } from "../adapters/terminal.ts";
import { createCatalog } from "../diagnostics/catalog.ts";
import { describeProblem } from "../diagnostics/report.ts";
import { EXIT_STATUS_BY_STOP } from "../domain/exit.ts";
import { EXIT_STATUS_BY_CODE } from "../domain/problems.ts";

const HELP_WIDTH = 80;

const createProgram = ({ stderr, stdout }: Pick<Host, "stderr" | "stdout">) =>
  new Command("pacca")
    .version(pkg.version)
    .exitOverride()
    .configureOutput({
      getErrHasColors: () => false,
      getErrHelpWidth: () => HELP_WIDTH,
      getOutHasColors: () => false,
      getOutHelpWidth: () => HELP_WIDTH,
      writeErr: (text) => {
        stderr.write(text);
      },
      writeOut: (text) => {
        stdout.write(text);
      },
    });

export const runCli = async (
  host: Pick<Host, "args" | "env" | "setExitStatus" | "stderr" | "stdout">,
  docsFile: URL
) => {
  onStdoutClosed(host.stdout, () => {
    host.setExitStatus(EXIT_STATUS_BY_STOP["stdout-closed"]);
  });

  try {
    await createProgram(host).parseAsync(host.args, { from: "user" });
  } catch (error) {
    if (error instanceof CommanderError) {
      host.setExitStatus(error.exitCode);

      return;
    }

    const problem = { cause: error, code: "PACCA_UNEXPECTED" } as const;

    host.stderr.write(
      `${describeProblem(createCatalog(docsFile), problem, streamStyles(host.env, host.stderr))}\n`
    );
    host.setExitStatus(EXIT_STATUS_BY_CODE[problem.code]);
  }
};
