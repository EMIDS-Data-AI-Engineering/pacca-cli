import {
  CommanderError,
  InvalidArgumentError,
  Option,
} from "@commander-js/extra-typings";
import type { Command, OptionValues } from "@commander-js/extra-typings";

import pkg from "../../package.json" with { type: "json" };
import type { SavedKey } from "../actions/setup.ts";
import { BranchSchema } from "../domain/branch.ts";
import { COMMAND_NAMES } from "../domain/commands.ts";
import type { CommandName, Variant } from "../domain/commands.ts";
import { readComposeArgs, refusalText } from "../domain/compose-args.ts";
import type { ComposeRequest } from "../domain/compose-args.ts";
import type { LinkRequest } from "../domain/link.ts";
import { DEFAULT_TAIL, parseTail } from "../domain/logs.ts";
import type { LogsRequest } from "../domain/logs.ts";
import { PaccaError } from "../domain/problems.ts";
import type { Problem } from "../domain/problems.ts";
import type { SettingFlags } from "../domain/settings.ts";
import { closest } from "../utils/closest.ts";
import { commandEpilogue } from "./help.ts";
import type { HelpSection } from "./help.ts";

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
    CommandName,
    {
      readonly changes: readonly string[];
      readonly example: string;
      readonly group: keyof typeof HEADINGS;
      readonly summary: string;
    }
  >
>;

const COMPOSE_SECTIONS = [
  {
    heading: "What pacca runs:",
    lines: [
      "docker compose -p <project> -f <compose file> [-f <override>] <args...>",
      "The override is passed when a stopgap applies. pacca exits with",
      "compose's exit status. pacca's own options go before `compose`.",
      "To see compose's own help, run `pacca compose -- --help`.",
    ],
  },
  {
    heading: "How pacca reads the arguments:",
    lines: [
      "The subcommand is the first argument that is neither one of compose's",
      "own options nor the value of one. Before it, -f, --file, -p, and",
      "--project-name are refused, since pacca passes the stack's file and",
      "project itself. After it they belong to the subcommand, as in",
      "`pacca compose run -p 8080:80 backend`.",
      "`config` gets --no-env-resolution unless it already has it.",
      "After an option pacca does not know, it cannot tell which argument is",
      "the subcommand. It then refuses those four options anywhere, takes the",
      "lock, and adds --no-env-resolution after the first argument that is",
      "exactly `config`.",
    ],
  },
  {
    heading: "When it takes the workspace lock:",
    lines: [
      "unless the subcommand is config, events, exec, images, logs, ls, port,",
      "ps, top, or version, or there is none",
    ],
  },
] as const satisfies readonly HelpSection[];

export const unknownCommand = (name: string) =>
  ({
    closest: closest(name, COMMAND_NAMES),
    code: "PACCA_UNKNOWN_COMMAND",
    name,
  }) satisfies Problem;

export interface Globals {
  readonly json: boolean;
  readonly quiet: boolean;
  readonly workspace: string | null;
}

interface Payloads {
  readonly compose: ComposeRequest;
  readonly install: { readonly remove: boolean };
  readonly link: LinkRequest;
  readonly logs: LogsRequest;
  readonly setup:
    | { readonly given: readonly SavedKey[]; readonly remove: false }
    | { readonly remove: true };
  readonly up: { readonly sync: boolean };
}

export type RequestOf<Name extends CommandName> = Name extends keyof Payloads
  ? Payloads[Name]
  : null;

export type Invocation<Name extends CommandName = CommandName> = {
  readonly [K in Name]: {
    readonly command: K;
    readonly globals: Globals;
    readonly repos: readonly string[];
    readonly request: RequestOf<K>;
    readonly settings: SettingFlags;
    readonly variant: Variant;
  };
}[Name];

export type Run = (invocation: Invocation) => Promise<void> | void;

export const VERSION_REQUESTED = "pacca.version";

const HELP = "-h, --help";
const SHOW_HELP = "show this help";
const JOBS = "--jobs <n>";
const USE = "--use <repo=branch>";

const dirOf = (text: string) => {
  if (text === "") {
    throw new InvalidArgumentError("It must name a directory");
  }

  return text;
};

export const withGlobalOptions = <
  Args extends unknown[],
  Opts extends OptionValues,
  GlobalOpts extends OptionValues,
>(
  command: Command<Args, Opts, GlobalOpts>
) =>
  command
    .optionsGroup("Global options:")
    .option("-C, --workspace <dir>", "use the workspace in <dir>", dirOf)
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

const NO_SETTING_FLAGS: SettingFlags = {
  branch: null,
  fallback: null,
  jobs: null,
  use: [],
};

interface Input {
  readonly repos?: readonly string[];
  readonly settings?: Partial<SettingFlags>;
  readonly variant?: Variant;
}

type Call = {
  readonly [Name in CommandName]: {
    readonly command: Name;
    readonly request: RequestOf<Name>;
  } & Input;
}[CommandName];

const collect = (value: string, previous?: readonly string[]) => [
  ...(previous ?? []),
  value,
];

const branchOf = (text: string) => {
  const branch = BranchSchema.safeParse(text);

  if (!branch.success) {
    throw new InvalidArgumentError("It must be a valid branch name");
  }

  return branch.data;
};

const tailOf = (text: string) => {
  const tail = parseTail(text);

  if (tail === null) {
    throw new InvalidArgumentError("It must be a whole number, 0 or more");
  }

  return tail;
};

export const addCommands = (
  program: ReturnType<typeof withGlobalOptions<[], OptionValues, OptionValues>>,
  run: Run
) => {
  const entry = (name: CommandName, sections: readonly HelpSection[] = []) => {
    const { changes, example, group, summary } = COMMANDS[name];

    return program
      .command(name)
      .description(summary)
      .helpGroup(HEADINGS[group])
      .addHelpText("after", commandEpilogue(changes, example, sections));
  };

  const invoke = async (
    own: { readonly opts: () => GlobalValues },
    call: Call
  ) => {
    await run({
      ...call,
      globals: globalsOf({ ...program.opts(), ...own.opts() }),
      repos: call.repos ?? [],
      settings: { ...NO_SETTING_FLAGS, ...call.settings },
      variant: call.variant ?? call.command,
    });
  };

  const status = withGlobalOptions(
    entry("status").argument(
      "[repo...]",
      "the repositories to show, all of them when none is named"
    )
  );

  status.action(async (repos) => {
    await invoke(status, { command: "status", request: null, repos });
  });

  const ps = withGlobalOptions(entry("ps"));

  ps.action(async () => {
    await invoke(ps, { command: "ps", request: null });
  });

  const logs = withGlobalOptions(
    entry("logs")
      .argument("<service-or-repo...>", "the services whose logs to show")
      .option(
        "--tail <n>",
        `show the last <n> lines of each log (default ${DEFAULT_TAIL})`,
        tailOf
      )
      .option("--since <time>", "show only lines since <time>")
      .option("--follow", "keep printing new lines")
  );

  logs.action(async (names, { follow = false, since = null, tail }) => {
    if (follow && globalsOf(logs.optsWithGlobals()).json) {
      logs.error("option '--follow' cannot be used with option '--json'");
    }

    await invoke(logs, {
      command: "logs",
      request: { follow, names, since, tail: tail ?? DEFAULT_TAIL },
    });
  });

  const doctor = withGlobalOptions(entry("doctor"));

  doctor.action(async () => {
    await invoke(doctor, { command: "doctor", request: null });
  });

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

    await invoke(up, {
      command: "up",
      request: { sync: sync === true },
      settings: { jobs: jobs ?? null, use: use ?? [] },
      variant: sync === true ? "up --sync" : "up",
    });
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

  sync.action(async (repos, { jobs, use }) => {
    await invoke(sync, {
      repos,
      command: "sync",
      request: null,
      settings: { jobs: jobs ?? null, use: use ?? [] },
    });
  });

  const link = withGlobalOptions(
    entry("link")
      .argument("<repo>", "the repository whose link to point")
      .argument(
        "<branch>",
        "the branch whose checkout the link points at",
        branchOf
      )
  );

  link.action(async (repo, branch) => {
    await invoke(link, { command: "link", repos: [repo], request: { branch } });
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

  install.action(async (repos, { jobs, remove = false }) => {
    await invoke(install, {
      repos,
      command: "install",
      request: { remove },
      settings: { jobs: jobs ?? null },
      variant: remove ? "install --remove" : "install",
    });
  });

  const migrate = withGlobalOptions(entry("migrate"));

  migrate.action(async () => {
    await invoke(migrate, { command: "migrate", request: null });
  });

  const down = withGlobalOptions(entry("down"));

  down.action(async () => {
    await invoke(down, { command: "down", request: null });
  });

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

  setup.action(async ({ branch, fallback, remove }) => {
    await invoke(setup, {
      command: "setup",
      request:
        remove === true
          ? { remove }
          : {
              given: [
                ...(branch === undefined ? [] : (["branch"] as const)),
                ...(fallback === undefined ? [] : (["fallback"] as const)),
              ],
              remove: false,
            },
      settings: { branch: branch ?? null, fallback: fallback ?? null },
      variant: remove === true ? "setup --remove" : "setup",
    });
  });

  const compose = entry("compose", COMPOSE_SECTIONS)
    .helpOption(false)
    .configureHelp({
      ...program.configureHelp(),
      visibleOptions: () => [
        new Option(HELP, `${SHOW_HELP}, when it is the only argument`),
      ],
    })
    .usage("[--] <args...>")
    .argument("[args...]", "the arguments to pass to docker compose")
    .passThroughOptions()
    .allowUnknownOption();

  compose.action(async () => {
    if (program.opts().json === true) {
      compose.error(
        "option '--json' does not work with `compose`, which prints docker compose's own output"
      );
    }

    const read = readComposeArgs(program.args.slice(1));

    if (read.kind === "run") {
      await invoke(compose, { command: "compose", request: read.request });
    } else if (read.kind === "help") {
      compose.outputHelp();
    } else {
      compose.error(
        read.kind === "empty"
          ? "missing required argument 'args'"
          : refusalText(read)
      );
    }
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
