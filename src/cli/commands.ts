import { CommanderError, Option } from "@commander-js/extra-typings";
import type { Command, OptionValues } from "@commander-js/extra-typings";

import pkg from "../../package.json" with { type: "json" };
import { PaccaError } from "../domain/problems.ts";
import type { Problem } from "../domain/problems.ts";
import { parseRepoNames } from "../domain/repos.ts";
import { closest } from "../utils/closest.ts";
import { commandEpilogue } from "./help.ts";

const HEADINGS = {
  changes: "Changes:",
  compose: "Raw compose:",
  reads: "Reads, which change nothing:",
} as const;

export const COMMANDS = {
  compose: {
    changes: [
      "whatever the docker compose subcommand changes. Its output passes",
      "through unchanged, so it can show secrets: even `config` with",
      "--no-env-resolution, which pacca adds, shows the credentials the",
      "compose file writes inline in each DATABASE_URL.",
    ],
    example: "pacca compose exec backend sh",
    group: "compose",
    summary: "run `docker compose` on this stack",
  },
  doctor: {
    changes: ["nothing"],
    example: "pacca doctor --json",
    group: "reads",
    summary: "check everything pacca needs, all at once",
  },
  down: {
    changes: [
      "removes the stack's containers. Volumes are kept, so the database",
      "survives.",
    ],
    example: "pacca down",
    group: "changes",
    summary: "stop the stack and keep its volumes",
  },
  install: {
    changes: [
      "installs Node and Python packages inside each checkout. --remove",
      "takes away what install made.",
    ],
    example: "pacca install cortex-ui",
    group: "changes",
    summary: "install each checkout's Node and Python packages",
  },
  link: {
    changes: [
      "one link in .pacca/checkouts/, and adds a worktree when the branch",
      "has none",
    ],
    example: "pacca link cortex-api feature/login",
    group: "changes",
    summary: "point one link at the checkout of a branch",
  },
  logs: {
    changes: ["nothing"],
    example: "pacca logs backend --tail 50",
    group: "reads",
    summary: "show the end of each named service's log",
  },
  migrate: {
    changes: [
      "builds the images, starts the database containers, creates missing",
      "schemas, and runs each service's migrations",
    ],
    example: "pacca migrate",
    group: "changes",
    summary: "bring every database schema up to date",
  },
  ps: {
    changes: ["nothing"],
    example: "pacca ps --json",
    group: "reads",
    summary: "show whether the stack runs and where its pages answer",
  },
  setup: {
    changes: [
      "writes the config file and the launcher ~/.local/bin/pacca. --remove",
      "takes both away.",
    ],
    example: "pacca setup --branch dev --fallback main",
    group: "changes",
    summary: "save the workspace and write a launcher",
  },
  status: {
    changes: ["nothing. It never contacts origin."],
    example: "pacca status cortex-api",
    group: "reads",
    summary: "show where links point and the state of each worktree",
  },
  sync: {
    changes: [
      "clones, fetches, and switches repositories in the workspace, and",
      "points the links in .pacca/checkouts/ at them. It never calls docker.",
    ],
    example: "pacca sync cortex-api --use cortex-api=feature/login",
    group: "changes",
    summary: "clone or update repositories and point their links",
  },
  up: {
    changes: [
      "with --sync, what sync changes. Then the session key file, the",
      "images, the database schemas, and the running containers.",
    ],
    example: "pacca up --sync --use cortex-api=feature/login",
    group: "changes",
    summary: "sync when asked, build, migrate, and start the stack",
  },
} as const satisfies Readonly<
  Record<
    string,
    {
      readonly changes: readonly string[];
      readonly example: string;
      readonly group: keyof typeof HEADINGS;
      readonly summary: string;
    }
  >
>;

export type CommandName = keyof typeof COMMANDS;

export const unknownCommand = (name: string) =>
  ({
    closest: closest(name, Object.keys(COMMANDS)),
    code: "PACCA_UNKNOWN_COMMAND",
    name,
  }) satisfies Problem;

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

const HELP = "-h, --help";
const SHOW_HELP = "show this help";
const JOBS = "--jobs <n>";
const USE = "--use <repo=branch>";

export const withGlobalOptions = <
  Args extends unknown[],
  Opts extends OptionValues,
  GlobalOpts extends OptionValues,
>(
  command: Command<Args, Opts, GlobalOpts>
) =>
  command
    .optionsGroup("Global options:")
    .option("-C, --workspace <dir>", "use the workspace in <dir>")
    .option("--json", "print the result as one JSON document")
    .option("-q, --quiet", "leave out step headers, notes, and child output")
    .option("--version", "print pacca's version")
    .helpOption(HELP, SHOW_HELP)
    .on("option:version", () => {
      throw new CommanderError(0, VERSION_REQUESTED, pkg.version);
    });

interface GlobalValues {
  readonly json?: true | undefined;
  readonly quiet?: true | undefined;
  readonly workspace?: string | undefined;
}

const globalsOf = ({ json, quiet, workspace }: GlobalValues) =>
  ({
    json: json === true,
    quiet: quiet === true,
    workspace: workspace ?? null,
  }) satisfies Globals;

const requireRepoNames = (typed: readonly string[]) => {
  const {
    names,
    problems: [first, ...rest],
  } = parseRepoNames(typed);

  if (first !== undefined) {
    throw new PaccaError([first, ...rest]);
  }

  return names;
};

const collect = (value: string, previous?: readonly string[]) => [
  ...(previous ?? []),
  value,
];

export const addCommands = (
  program: ReturnType<typeof withGlobalOptions<[], OptionValues, OptionValues>>,
  run: Run
) => {
  const entry = (name: CommandName) => {
    const { changes, example, group, summary } = COMMANDS[name];

    return program
      .command(name)
      .description(summary)
      .helpGroup(HEADINGS[group])
      .addHelpText("after", commandEpilogue(changes, example));
  };

  const runs =
    (name: CommandName, own: { readonly opts: () => GlobalValues }) =>
    async () => {
      await run(name, globalsOf({ ...program.opts(), ...own.opts() }));
    };

  const status = withGlobalOptions(
    entry("status").argument(
      "[repo...]",
      "the repositories to show, all of them when none is named"
    )
  );

  status.action(async (repos) => {
    requireRepoNames(repos);
    await runs("status", status)();
  });

  const ps = withGlobalOptions(entry("ps"));
  ps.action(runs("ps", ps));

  const logs = withGlobalOptions(
    entry("logs")
      .argument("<service-or-repo...>", "the services whose logs to show")
      .option("--tail <n>", "show the last <n> lines of each log (default 100)")
      .option("--since <time>", "show only lines since <time>")
      .option("--follow", "keep printing new lines")
  );

  logs.action(async () => {
    if (logs.opts().follow === true && globalsOf(logs.optsWithGlobals()).json) {
      logs.error("option '--follow' cannot be used with option '--json'");
    }

    await runs("logs", logs)();
  });

  const doctor = withGlobalOptions(entry("doctor"));
  doctor.action(runs("doctor", doctor));

  const up = withGlobalOptions(
    entry("up")
      .option("--sync", "sync the repositories first")
      .option(
        USE,
        "with --sync, run <branch> of <repo> this time (repeatable)",
        collect
      )
      .option(
        JOBS,
        "with --sync, how many repositories to fetch at once (default 8)"
      )
  );

  up.action(async () => {
    const { jobs, sync, use } = up.opts();

    if (sync !== true && (use !== undefined || jobs !== undefined)) {
      up.error(
        `option '${use === undefined ? JOBS : USE}' cannot be used without option '--sync'`
      );
    }

    await runs("up", up)();
  });

  const sync = withGlobalOptions(
    entry("sync")
      .argument(
        "[repo...]",
        "the repositories to sync, all of them when none is named"
      )
      .option(USE, "run <branch> of <repo> this time (repeatable)", collect)
      .option(JOBS, "how many repositories to fetch at once (default 8)")
  );

  sync.action(async (repos) => {
    requireRepoNames(repos);
    await runs("sync", sync)();
  });

  const link = withGlobalOptions(
    entry("link")
      .argument("<repo>", "the repository whose link to point")
      .argument("<branch>", "the branch whose checkout the link points at")
  );

  link.action(async (repo) => {
    requireRepoNames([repo]);
    await runs("link", link)();
  });

  const install = withGlobalOptions(
    entry("install")
      .argument(
        "[repo...]",
        "the repositories to install, all of them when none is named"
      )
      .addOption(
        new Option(
          JOBS,
          "how many installs to run at once (default 3)"
        ).conflicts("remove")
      )
      .option("--remove", "take away what install made")
  );

  install.action(async (repos) => {
    requireRepoNames(repos);
    await runs("install", install)();
  });

  const migrate = withGlobalOptions(entry("migrate"));
  migrate.action(runs("migrate", migrate));

  const down = withGlobalOptions(entry("down"));
  down.action(runs("down", down));

  const setup = withGlobalOptions(
    entry("setup")
      .option("--branch <branch>", "save <branch> as the branch to run")
      .option(
        "--fallback <branch>",
        "save <branch> as the branch where origin has no --branch"
      )
      .addOption(
        new Option(
          "--remove",
          "take away the launcher and the config file"
        ).conflicts(["branch", "fallback"])
      )
  );

  setup.action(runs("setup", setup));

  const compose = entry("compose")
    .helpOption(HELP, SHOW_HELP)
    .usage("[--] <args...>")
    .argument("<args...>", "the arguments to pass to docker compose");

  compose.action(async () => {
    if (program.opts().json === true) {
      compose.error(
        "option '--json' does not work with `compose`, which prints docker compose's own output"
      );
    }

    await runs("compose", compose)();
  });

  withGlobalOptions(
    program
      .command("help", { hidden: true })
      .argument("[command]")
      .description("show the help for pacca or for one command")
  ).action((name) => {
    if (name === undefined) {
      program.outputHelp();

      return;
    }

    const found = program.commands.find(
      (subcommand) => subcommand.name() === name
    );

    if (found === undefined) {
      throw new PaccaError([unknownCommand(name)]);
    }

    found.outputHelp();
  });
};
