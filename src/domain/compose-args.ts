type OptionKind = "flag" | "replaces" | "value";

const LONG_OPTIONS = new Map<string, OptionKind>([
  ["--all-resources", "flag"],
  ["--ansi", "value"],
  ["--compatibility", "flag"],
  ["--dry-run", "flag"],
  ["--env-file", "value"],
  ["--file", "replaces"],
  ["--help", "flag"],
  ["--parallel", "value"],
  ["--profile", "value"],
  ["--progress", "value"],
  ["--project-directory", "value"],
  ["--project-name", "replaces"],
]);

const SHORT_OPTIONS = new Map([
  ["f", "--file"],
  ["h", "--help"],
  ["p", "--project-name"],
]);

const NO_LOCK: ReadonlySet<string> = new Set([
  "config",
  "events",
  "exec",
  "images",
  "logs",
  "ls",
  "port",
  "ps",
  "top",
  "version",
]);

const NO_DAEMON: ReadonlySet<string> = new Set(["config", "version"]);

const HELP: ReadonlySet<string> = new Set(["--help", "-h"]);

const SEPARATOR = "--";

const KEEP_SECRETS = "--no-env-resolution";

interface OptionRead {
  readonly kind: OptionKind;
  readonly name: string;
  readonly takesNext: boolean;
}

const readLong = (arg: string) => {
  const equals = arg.indexOf("=");
  const name = equals === -1 ? arg : arg.slice(0, equals);
  const kind = LONG_OPTIONS.get(name);

  return kind === undefined
    ? null
    : ({
        kind,
        name,
        takesNext: kind !== "flag" && equals === -1,
      } satisfies OptionRead);
};

const readShort = (arg: string) => {
  for (let index = 1; index < arg.length; index += 1) {
    const name = SHORT_OPTIONS.get(arg.charAt(index));
    const kind = name === undefined ? undefined : LONG_OPTIONS.get(name);

    if (name === undefined || kind === undefined) {
      return null;
    }

    if (kind !== "flag") {
      return {
        kind,
        name,
        takesNext: index === arg.length - 1,
      } satisfies OptionRead;
    }
  }

  return { kind: "flag", name: arg, takesNext: false } satisfies OptionRead;
};

const isOption = (arg: string) => arg.startsWith("-") && arg !== "-";

const readOption = (arg: string) =>
  arg.startsWith("--") ? readLong(arg) : readShort(arg);

/** What `pacca compose` hands docker compose, and what it needs for that. */
export interface ComposeRequest {
  readonly args: readonly string[];
  readonly lock: boolean;
  readonly needsDaemon: boolean;
}

export interface Replacing {
  readonly flag: string;
  readonly name: string;
}

export type ComposeArgs =
  | { readonly kind: "empty" }
  | { readonly kind: "help" }
  | ({
      readonly kind: "refused";
      readonly unknown: string | null;
    } & Replacing)
  | { readonly kind: "run"; readonly request: ComposeRequest };

type Lead =
  | { readonly kind: "refused"; readonly replacing: Replacing }
  | { readonly kind: "subcommand"; readonly at: number | null }
  | { readonly kind: "unsure"; readonly unknown: string };

const readLead = (args: readonly string[]) => {
  let at = 0;

  while (at < args.length) {
    const arg = args[at] ?? "";

    if (!isOption(arg)) {
      return { at, kind: "subcommand" } satisfies Lead;
    }

    const read = arg === SEPARATOR ? null : readOption(arg);

    if (read === null) {
      return { kind: "unsure", unknown: arg } satisfies Lead;
    }

    if (read.kind === "replaces") {
      return {
        kind: "refused",
        replacing: { flag: arg, name: read.name },
      } satisfies Lead;
    }

    at += read.takesNext ? 2 : 1;
  }

  return { at: null, kind: "subcommand" } satisfies Lead;
};

const replacingIn = (args: readonly string[]) =>
  args.flatMap((arg) => {
    const read = isOption(arg) ? readOption(arg) : null;

    return read?.kind === "replaces" ? [{ flag: arg, name: read.name }] : [];
  });

const keepingSecrets = (args: readonly string[], config: number) => {
  if (config === -1) {
    return args;
  }

  const after = args.slice(config + 1);
  const end = after.indexOf(SEPARATOR);
  const options = end === -1 ? after : after.slice(0, end);

  return options.includes(KEEP_SECRETS)
    ? args
    : [...args.slice(0, config + 1), KEEP_SECRETS, ...after];
};

/**
 * Reads the arguments after `pacca compose`, `raw` keeping a leading `--`.
 *
 * `--help` or `-h` alone asks for pacca's help. A leading `--` is pacca's own
 * and is dropped. The subcommand is the first argument that is neither one of
 * compose's own options nor the value of one. Without one, compose only
 * prints its usage, so the run needs neither the lock nor the daemon. `-f`,
 * `--file`, `-p`, and `--project-name` before it are refused, since pacca
 * passes the stack's file and project itself. After an option pacca does not know, pacca cannot be
 * sure which argument is the subcommand: it then refuses those four anywhere,
 * takes the lock, and treats an argument that is exactly `config` as the
 * subcommand when it adds `--no-env-resolution`.
 */
export const readComposeArgs = (raw: readonly string[]) => {
  const [only, ...more] = raw;

  if (only !== undefined && more.length === 0 && HELP.has(only)) {
    return { kind: "help" } satisfies ComposeArgs;
  }

  const args = only === SEPARATOR ? more : raw;

  if (args.length === 0) {
    return { kind: "empty" } satisfies ComposeArgs;
  }

  const lead = readLead(args);

  if (lead.kind === "refused") {
    return {
      kind: "refused",
      unknown: null,
      ...lead.replacing,
    } satisfies ComposeArgs;
  }

  if (lead.kind === "unsure") {
    const [replacing] = replacingIn(args);

    return (
      replacing === undefined
        ? {
            kind: "run",
            request: {
              args: keepingSecrets(args, args.indexOf("config")),
              lock: true,
              needsDaemon: true,
            },
          }
        : { kind: "refused", unknown: lead.unknown, ...replacing }
    ) satisfies ComposeArgs;
  }

  const subcommand = lead.at === null ? null : (args[lead.at] ?? null);

  return {
    kind: "run",
    request: {
      args:
        subcommand === "config" ? keepingSecrets(args, lead.at ?? -1) : args,
      lock: subcommand !== null && !NO_LOCK.has(subcommand),
      needsDaemon: subcommand !== null && !NO_DAEMON.has(subcommand),
    },
  } satisfies ComposeArgs;
};

/** Why pacca refuses the arguments, as a usage error's detail. */
export const refusalText = ({
  flag,
  name,
  unknown,
}: Extract<ComposeArgs, { kind: "refused" }>) => {
  const option = flag.startsWith(name) ? `'${flag}'` : `'${flag}' (${name})`;
  const because = "pacca passes the stack's compose file and project itself";

  return unknown === null
    ? `option ${option} is refused before the subcommand, since ${because}`
    : `option ${option} is refused, since ${because}, and after '${unknown}' it cannot tell which argument is the subcommand`;
};
