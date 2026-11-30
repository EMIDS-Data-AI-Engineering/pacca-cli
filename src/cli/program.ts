import { Command, CommanderError } from "@commander-js/extra-typings";

import pkg from "../../package.json" with { type: "json" };
import { runCompose } from "../actions/compose.ts";
import { doctor } from "../actions/doctor.ts";
import { down } from "../actions/down.ts";
import { install, removeInstalls } from "../actions/install.ts";
import { link } from "../actions/link.ts";
import { readLogs, showLogs } from "../actions/logs.ts";
import { migrate } from "../actions/migrate.ts";
import { ps } from "../actions/ps.ts";
import { removeSetup, setup } from "../actions/setup.ts";
import { status } from "../actions/status.ts";
import { syncRepos } from "../actions/sync.ts";
import { up } from "../actions/up.ts";
import type { Host } from "../adapters/host.ts";
import { aliveBy, takeLock } from "../adapters/lock.ts";
import type { Lock } from "../adapters/lock.ts";
import { watchPipes } from "../adapters/output.ts";
import { createChildren, createRunner } from "../adapters/run.ts";
import type { Children, Runner } from "../adapters/run.ts";
import { readConfig } from "../adapters/saved.ts";
import { createStopper } from "../adapters/stop.ts";
import type { Stopper } from "../adapters/stop.ts";
import { hasColour, streamStyles } from "../adapters/terminal.ts";
import { chooseWorkspace } from "../adapters/workspace.ts";
import { createCatalog } from "../diagnostics/catalog.ts";
import { describeProblem, envelopeError } from "../diagnostics/report.ts";
import { NEEDS } from "../domain/commands.ts";
import type { CommandName, Tolerable } from "../domain/commands.ts";
import { renderDoctor } from "../domain/doctor-view.ts";
import { renderDown } from "../domain/down-view.ts";
import { failed, renderEnvelope, succeeded } from "../domain/envelope.ts";
import type { Json } from "../domain/envelope.ts";
import { noteLine } from "../domain/lines.ts";
import { renderLink } from "../domain/link-view.ts";
import { clearedText } from "../domain/lock.ts";
import { renderMigrate } from "../domain/migrate-view.ts";
import { exitStatusOf, PaccaError } from "../domain/problems.ts";
import type { Problem, Problems } from "../domain/problems.ts";
import { renderPs } from "../domain/ps-view.ts";
import { parseRepoNames } from "../domain/repos.ts";
import { readSettings } from "../domain/settings.ts";
import type { Env, SavedSettings } from "../domain/settings.ts";
import { renderSetup, renderSetupRemove } from "../domain/setup-view.ts";
import { renderStatus, renderStatusRows } from "../domain/status-view.ts";
import { plainStyles } from "../domain/styles.ts";
import type { Styles } from "../domain/styles.ts";
import { renderLeft } from "../domain/sync-view.ts";
import { renderUp, renderUpFailed } from "../domain/up-view.ts";
import { workspaceProblems } from "../domain/workspace.ts";
import type { WorkspaceLookup } from "../domain/workspace.ts";
import {
  addCommands,
  VERSION_REQUESTED,
  withGlobalOptions,
} from "./commands.ts";
import type { Invocation, RequestOf, Run } from "./commands.ts";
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
  const read = readSettings(settings, env, config.saved, named.names);
  const needs = NEEDS[variant];

  const problems = [
    ...named.problems,
    ...read.problems,
    ...config.problems,
    ...workspaceProblems(needs.workspace, workspace),
  ];

  const tolerated = (problem: Problem): problem is Problem<Tolerable> =>
    needs.runsDespite.some((code) => code === problem.code);

  const [first, ...rest] = problems.filter((problem) => !tolerated(problem));

  if (first !== undefined) {
    throw new PaccaError([first, ...rest]);
  }

  return {
    repos: named.names,
    settings: read.settings,
    tolerated: problems.filter(tolerated),
    workspace,
  };
};

interface Outcome<Result extends Json> {
  readonly problems: readonly Problem[];
  readonly resultOnFailure: "keep" | "leave-out";
  readonly value: Result;
}

interface HeldLock {
  lock: Lock | null;
}

type Finish = <Result extends Json>(
  outcome: Outcome<Result>,
  render: (result: Result, styles: Styles) => string
) => void;

type Context = ReturnType<typeof prepare> & {
  readonly beforeStep: () => Promise<void>;
  readonly show: (line: (styles: Styles) => string) => void;
  readonly takeLock: () => void;
  readonly config: Awaited<ReturnType<typeof readConfig>>;
  readonly describe: (problem: Problem) => string;
  readonly entry: string;
  readonly env: Env;
  readonly hold: Stopper["hold"];
  readonly isAlive: (pid: number) => boolean;
  readonly json: boolean;
  readonly pid: number;
  readonly runner: Runner;
  readonly say: (line: (styles: Styles) => string) => void;
  readonly setExitStatus: (status: number) => void;
  readonly toStdout: (text: string) => void;
};

type Actions = {
  readonly [Name in CommandName]: (
    context: Context,
    finish: Finish,
    request: RequestOf<Name>
  ) => Promise<void>;
};

const renderNothing = () => "";

const ACTIONS: Actions = {
  compose: async (context, finish, request) => {
    const ran = await runCompose({ ...context, request });

    finish(
      { problems: ran.problems, resultOnFailure: "leave-out", value: null },
      renderNothing
    );
    context.setExitStatus(ran.status);
  },
  doctor: async (context, finish) => {
    finish(
      { ...(await doctor(context)), resultOnFailure: "keep" },
      renderDoctor
    );
  },
  down: async (context, finish) => {
    finish(
      { ...(await down(context)), resultOnFailure: "leave-out" },
      renderDown
    );
  },
  install: async (context, finish, request) => {
    const row = context.json ? renderNothing : context.show;

    if (request.remove) {
      finish(
        { ...(await removeInstalls(context, row)), resultOnFailure: "keep" },
        renderNothing
      );
    } else {
      finish(
        { ...(await install(context, row)), resultOnFailure: "keep" },
        renderNothing
      );
    }
  },
  link: async (context, finish, request) => {
    const { pacca, ...outcome } = await link({ ...context, request });

    finish({ ...outcome, resultOnFailure: "leave-out" }, (result, styles) =>
      renderLink(
        result,
        { pacca, defaultBranch: context.settings.branch },
        styles
      )
    );
  },
  logs: async (context, finish, request) => {
    const input = { ...context, request };

    if (context.json) {
      finish(
        { ...(await readLogs(input)), resultOnFailure: "leave-out" },
        renderNothing
      );
    } else {
      await showLogs(input, context.toStdout);
    }
  },
  migrate: async (context, finish) => {
    finish(
      { ...(await migrate(context)), resultOnFailure: "leave-out" },
      renderMigrate
    );
  },
  ps: async (context, finish) => {
    finish({ ...(await ps(context)), resultOnFailure: "leave-out" }, renderPs);
  },
  setup: async (context, finish, request) => {
    if (request.remove) {
      finish(
        { ...(await removeSetup(context)), resultOnFailure: "leave-out" },
        renderSetupRemove
      );
    } else {
      finish(
        {
          ...(await setup({ ...context, given: request.given })),
          resultOnFailure: "leave-out",
        },
        renderSetup
      );
    }
  },
  sync: async (context, finish) => {
    const outcome = await syncRepos(
      context,
      context.json ? renderNothing : context.show
    );

    finish({ ...outcome, resultOnFailure: "keep" }, (result) =>
      renderLeft(result.left)
    );
  },
  up: async (context, finish, request) => {
    const { pacca, ...outcome } = await up({ ...context, request });

    finish({ ...outcome, resultOnFailure: "keep" }, (result, styles) =>
      outcome.problems.length === 0
        ? renderUp(result, { pacca }, styles)
        : renderUpFailed(result)
    );
  },
  status: async (context, finish) => {
    const outcome = await status(context);

    finish(
      { ...outcome, resultOnFailure: "leave-out" },
      outcome.problems.length === 0 ? renderStatus : renderStatusRows
    );
  },
};

const dispatch = async <Name extends CommandName>(
  invocation: Invocation<Name>,
  context: Context,
  finish: Finish
) => {
  const action: Actions[Name] = ACTIONS[invocation.command];

  await action(context, finish, invocation.request);
};

const execute =
  (
    host: Pick<
      Host,
      | "cwd"
      | "entry"
      | "env"
      | "kill"
      | "pid"
      | "platform"
      | "setExitStatus"
      | "stderr"
      | "stdout"
    >,
    {
      catalog,
      children,
      finish,
      stopper,
      toStdout,
    }: {
      readonly catalog: ReturnType<typeof createCatalog>;
      readonly children: Children;
      readonly finish: Finish;
      readonly stopper: Stopper;
      readonly toStdout: (text: string) => void;
    }
  ) =>
  async (invocation: Invocation) => {
    if (host.platform === "win32") {
      throw new PaccaError([
        { code: "PACCA_UNSUPPORTED_PLATFORM", platform: host.platform },
      ]);
    }

    const config = await readConfig(host.env);

    const workspace = await chooseWorkspace({
      cwd: host.cwd,
      flag: invocation.globals.workspace,
      saved: config.saved.workspace,
      variable: host.env.PACCA_WORKSPACE,
    });

    const prepared = prepare(invocation, { config, workspace, env: host.env });

    const runner = createRunner({
      children,
      env: host.env,
      quiet: invocation.globals.quiet,
      stderr: host.stderr,
    });

    const isAlive = aliveBy(host.kill);

    const say = (line: (styles: Styles) => string) => {
      if (!invocation.globals.quiet) {
        host.stderr.write(line(streamStyles(host.env, host.stderr)));
      }
    };

    const held: HeldLock = { lock: null };

    const holdLock = () => {
      const dir = prepared.workspace.chosen?.dir;

      if (held.lock !== null || dir === undefined) {
        return;
      }

      const lock = takeLock({
        isAlive,
        pid: host.pid,
        variant: invocation.variant,
        workspace: dir,
      });

      held.lock = lock;
      stopper.hold(lock);

      const { cleared } = lock;

      if (cleared !== null) {
        say((styles) => noteLine(clearedText(cleared), styles));
      }
    };

    const locks =
      invocation.command === "compose"
        ? invocation.request.lock
        : NEEDS[invocation.variant].lock === "takes";

    if (locks && prepared.workspace.chosen?.state === "workspace") {
      holdLock();
    }

    try {
      await dispatch(
        invocation,
        {
          ...prepared,
          config,
          isAlive,
          runner,
          say,
          toStdout,
          beforeStep: children.beforeStep,
          describe: (problem) => describeProblem(catalog, problem, plainStyles),
          entry: host.entry,
          env: host.env,
          hold: stopper.hold,
          setExitStatus: host.setExitStatus,
          show: (line) => {
            toStdout(line(streamStyles(host.env, host.stdout)));
          },
          takeLock: holdLock,
          json: invocation.globals.json,
          pid: host.pid,
        },
        finish
      );
    } finally {
      held.lock?.release();
    }
  };

export const runCli = async (
  host: Pick<
    Host,
    | "args"
    | "cwd"
    | "entry"
    | "env"
    | "exit"
    | "kill"
    | "onStopSignal"
    | "pid"
    | "platform"
    | "setExitStatus"
    | "stderr"
    | "stdout"
  >,
  docsFile: URL
) => {
  const children = createChildren();

  const stopper = createStopper({
    children,
    exit: host.exit,
    stderr: host.stderr,
    stdout: host.stdout,
  });

  host.onStopSignal(stopper.stop);

  const { toStdout } = watchPipes(host, () => {
    stopper.stop("stdout-closed");
  });

  const { command, json } = scanArgs(host.args);
  const catalog = createCatalog(docsFile);

  const answer = ([first, ...rest]: Problems, result?: Json) => {
    if (json) {
      host.stdout.write(
        renderEnvelope(
          failed(
            command,
            [envelopeError(first), ...rest.map(envelopeError)],
            result
          )
        )
      );
    }

    host.setExitStatus(exitStatusOf([first, ...rest]));
  };

  const fail = (problems: Problems, result?: Json) => {
    answer(problems, result);

    for (const problem of problems) {
      host.stderr.write(
        `${describeProblem(catalog, problem, streamStyles(host.env, host.stderr))}\n`
      );
    }
  };

  const finish: Finish = (
    { problems: [first, ...rest], resultOnFailure, value },
    render
  ) => {
    if (!json) {
      host.stdout.write(render(value, streamStyles(host.env, host.stdout)));
    }

    if (first !== undefined) {
      fail([first, ...rest], resultOnFailure === "keep" ? value : undefined);
    } else if (json) {
      host.stdout.write(renderEnvelope(succeeded(command, value)));
    }
  };

  const program = createProgram(
    {
      colours: {
        stderr: hasColour(host.env, host.stderr),
        stdout: hasColour(host.env, host.stdout),
      },
      stderr: host.stderr,
      stdout: host.stdout,
    },
    execute(host, { catalog, children, finish, stopper, toStdout })
  );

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
