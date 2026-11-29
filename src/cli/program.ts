import { Command, CommanderError } from "@commander-js/extra-typings";

import pkg from "../../package.json" with { type: "json" };
import type { Host } from "../adapters/host.ts";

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
  host: Pick<Host, "args" | "setExitStatus" | "stderr" | "stdout">
) => {
  try {
    await createProgram(host).parseAsync(host.args, { from: "user" });
  } catch (error) {
    if (!(error instanceof CommanderError)) {
      throw error;
    }

    host.setExitStatus(error.exitCode);
  }
};
