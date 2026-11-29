import { Command, CommanderError } from "@commander-js/extra-typings";

import pkg from "../../package.json" with { type: "json" };
import type { Host } from "../adapters/host.ts";
import { watchPipes } from "../adapters/output.ts";
import { readConfig } from "../adapters/saved.ts";
import { hasColour, streamStyles } from "../adapters/terminal.ts";
import { chooseWorkspace } from "../adapters/workspace.ts";
import { createCatalog } from "../diagnostics/catalog.ts";
import { describeProblem, envelopeError } from "../diagnostics/report.ts";
import { NEEDS } from "../domain/commands.ts";
import { failed, renderEnvelope, succeeded } from "../domain/envelope.ts";
import { EXIT_STATUS_BY_STOP } from "../domain/exit.ts";
import { exitStatusOf, PaccaError } from "../domain/problems.ts";
import type { Problem, Problems } from "../domain/problems.ts";
import { parseRepoNames } from "../domain/repos.ts";
import { readSettings } from "../domain/settings.ts";
import type { Env, SavedSettings } from "../domain/settings.ts";
import { workspaceProblems } from "../domain/workspace.ts";
import type { WorkspaceLookup } from "../domain/workspace.ts";
import {
  addCommands,
  VERSION_REQUESTED,
  withGlobalOptions,
} from "./commands.ts";
import type { Invocation, Run } from "./commands.ts";
import { HELP_WIDTH, styleTitle, TOP_LEVEL_EPILOGUE } from "./help.ts";
import { scanArgs } from "./scan.ts";
import { NO_COMMAND, usageProblem } from "./usage-error.ts";

type Writer = Pick<NodeJS.WritableStream, "write">;

export const createProgram = (
  {
    colours,
    stderr,
    stdout,
  }: {
    readonly colours: { readonly stderr: boolean; readonly stdout: boolean };
    readonly stderr: Writer;
    readonly stdout: Writer;
  },
  run: Run
) => {
  const program = withGlobalOptions(
    new Command("pacca")
      .enablePositionalOptions()
      .exitOverride()
      .showSuggestionAfterError(false)
      .configureHelp({
        styleTitle,
        subcommandTerm: (command) => command.name(),
      })
      .configureOutput({
        getErrHasColors: () => colours.stderr,
        getErrHelpWidth: () => HELP_WIDTH,
        getOutHasColors: () => colours.stdout,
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
  program.addHelpText("after", TOP_LEVEL_EPILOGUE);

  return program;
};

export const prepare = (
  { repos, settings, variant }: Invocation,
  {
    config,
    env,
    workspace,
  }: {
    readonly config: {
      readonly problems: readonly Problem[];
      readonly saved: SavedSettings;
    };
    readonly env: Env;
    readonly workspace: WorkspaceLookup;
  }
) => {
  const named = parseRepoNames(repos);
  const read = readSettings(settings, env, config.saved);
  const needs = NEEDS[variant];

  const [first, ...rest] = [
    ...named.problems,
    ...read.problems,
    ...config.problems,
    ...workspaceProblems(needs.workspace, workspace),
  ].filter(
    ({ code }) => !needs.runsDespite.some((despite) => despite === code)
  );

  if (first !== undefined) {
    throw new PaccaError([first, ...rest]);
  }

  return {
    repos: named.names,
    settings: read.settings,
    workspace: workspace.chosen,
  };
};

const notBuilt =
  (host: Pick<Host, "cwd" | "env">) => async (invocation: Invocation) => {
    const config = await readConfig(host.env);

    const workspace = await chooseWorkspace({
      cwd: host.cwd,
      flag: invocation.globals.workspace,
      saved: config.saved.workspace,
      variable: host.env.PACCA_WORKSPACE,
    });

    prepare(invocation, { config, workspace, env: host.env });

    throw new Error(`\`pacca ${invocation.command}\` is not built yet`);
  };

export const runCli = async (
  host: Pick<
    Host,
    "args" | "cwd" | "env" | "setExitStatus" | "stderr" | "stdout"
  >,
  docsFile: URL
) => {
  watchPipes(host, () => {
    host.setExitStatus(EXIT_STATUS_BY_STOP["stdout-closed"]);
  });

  const { command, json } = scanArgs(host.args);
  const catalog = createCatalog(docsFile);

  const program = createProgram(
    {
      colours: {
        stderr: hasColour(host.env, host.stderr),
        stdout: hasColour(host.env, host.stdout),
      },
      stderr: host.stderr,
      stdout: host.stdout,
    },
    notBuilt(host)
  );

  const answer = ([first, ...rest]: Problems) => {
    if (json) {
      host.stdout.write(
        renderEnvelope(
          failed(command, [envelopeError(first), ...rest.map(envelopeError)])
        )
      );
    }

    host.setExitStatus(exitStatusOf([first, ...rest]));
  };

  const fail = (problems: Problems) => {
    answer(problems);

    for (const problem of problems) {
      host.stderr.write(
        `${describeProblem(catalog, problem, streamStyles(host.env, host.stderr))}\n`
      );
    }
  };

  try {
    await program.parseAsync(host.args, { from: "user" });
  } catch (error) {
    if (error instanceof PaccaError) {
      fail(error.problems);
    } else if (!(error instanceof CommanderError)) {
      fail([{ cause: error, code: "PACCA_UNEXPECTED" }]);
    } else if (error.code === VERSION_REQUESTED) {
      host.stdout.write(
        json
          ? renderEnvelope(succeeded(command, { version: pkg.version }))
          : `${pkg.version}\n`
      );
      host.setExitStatus(0);
    } else if (error.exitCode === 0) {
      host.setExitStatus(0);
    } else if (error.code === "commander.help") {
      answer([NO_COMMAND]);
    } else {
      fail([usageProblem(error, program)]);
    }
  }
};
