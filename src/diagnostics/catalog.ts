import { defineDiagnostics } from "nostics";
import type { Diagnostic } from "nostics";

import { BranchSchema } from "../domain/branch.ts";
import type { PathFault } from "../domain/compose-check.ts";
import { missingEnvFileText } from "../domain/env-files.ts";
import { choiceOf, endingOf, listOf, shellCommand } from "../domain/format.ts";
import { gitWords } from "../domain/git-words.ts";
import { INSTALL_NODE, NEEDS_NODE } from "../domain/launcher.ts";
import type {
  BranchMissingReason,
  CheckoutReason,
  CheckoutReasonKind,
  CloneUnusableReason,
  LockUnusableReason,
  MakeWorkspaceReason,
  NotSyncedReason,
  ComposeReason,
  ComposeReasonKind,
  ConfigReason,
  ConfigReasonKind,
  Problem,
  ProblemCode,
  ProblemFields,
  ServiceReason,
  ServiceReasonKind,
  SessionKeyReason,
  SessionKeyReasonKind,
  SettingReason,
} from "../domain/problems.ts";
import { REPOS, shortName, variableOf } from "../domain/repos.ts";
import type { MissingEnvFile, Page, ServiceStatus } from "../domain/results.ts";
import { reasonOf } from "../domain/stack-up.ts";
import { DAEMON_DOWN, START_DAEMON, TOOLS } from "../domain/tools.ts";
import { WORKSPACE_SOURCE } from "../domain/workspace.ts";

const REPO_LIST = listOf(REPOS.map((name) => shortName(name)));

const reposFix = (closest: string | null) =>
  didYouMean(
    closest,
    `the repositories are ${REPO_LIST}, each with or without 'pacca-'`
  );

const EXPECTED = {
  branch: "a valid branch name",
  "compose-project":
    "lowercase letters, digits, hyphens, and underscores, starting with a letter or digit",
  "github-org": "letters, digits, and hyphens, starting with a letter or digit",
  jobs: "a whole number from 1 to 32",
  pair: "repo=branch",
  "pair-branch": "repo=branch with a valid branch name",
  "zero-or-one": "'0' or '1'",
} as const satisfies Record<
  Exclude<SettingReason["kind"], "not-named" | "repo">,
  string
>;

const EXPECTED_IN_CONFIG = {
  "absolute-path": "an absolute path",
  branch: "a valid branch name",
} as const satisfies Record<ConfigReason<"bad-value">["expected"], string>;

type ConfigWhy = {
  readonly [Kind in ConfigReasonKind]: (reason: ConfigReason<Kind>) => string;
};

const CONFIG_WHY: ConfigWhy = {
  "bad-value": ({ expected, json, key }) =>
    `has ${key} ${json}, which is not ${EXPECTED_IN_CONFIG[expected]}`,
  "not-json": () => "is not JSON",
  "not-object": ({ json }) => `holds ${json}, not an object`,
  unreadable: () => "cannot be read",
  "unknown-key": ({ json, key }) =>
    `has an unknown key '${key}', set to ${json}`,
};

const configWhy = <Kind extends ConfigReasonKind>(reason: ConfigReason<Kind>) =>
  CONFIG_WHY[reason.kind](reason);

const withoutFullStop = (text: string) =>
  text.slice(0, text.split("").findLastIndex((char) => char !== ".") + 1);

const lastWords = (tail: readonly string[]) => {
  const said = tail.findLast((line) => line.trim() !== "");

  return said === undefined ? "" : `: ${withoutFullStop(said.trim())}`;
};

type ComposeWhy = {
  readonly [Kind in ComposeReasonKind]: (reason: ComposeReason<Kind>) => string;
};

const COMPOSE_WHY: ComposeWhy = {
  "bad-shape": ({ file, path }) => {
    const config = `the compose config of '${file}'`;

    return path === ""
      ? `${config} is not in the form pacca reads`
      : `${config} has '${path}' in a form pacca does not read`;
  },
  missing: ({ file }) =>
    `pacca-control-plane's checkout has no compose file '${file}'`,
  "no-checkout": () =>
    "pacca-control-plane has no checkout, so there is no compose file to read",
  "not-json": ({ file }) =>
    `\`docker compose config --format json\` printed something other than JSON for '${file}'`,
  refused: ({ exit, file, signal }) =>
    `compose cannot read '${file}': \`docker compose config\` ${endingOf({ exit, signal })}`,
};

const COMPOSE_FIX = {
  "bad-shape":
    "report it as a bug in pacca, with what `docker compose version` prints",
  missing:
    "link pacca-control-plane to a branch whose checkout has docker-compose.yml with `pacca link pacca-control-plane <branch>`",
  "no-checkout": "run `pacca sync pacca-control-plane`",
  "not-json": "check that `docker compose version` reports version 2 or later",
  refused: "fix the compose file as compose's message above says",
} as const satisfies Record<ComposeReasonKind, string>;

const composeWhy = <Kind extends ComposeReasonKind>(
  reason: ComposeReason<Kind>
) => COMPOSE_WHY[reason.kind](reason);

const LOCK_UNUSABLE = {
  "cannot-make": {
    fix: () => "fix what the cause below says",
    why: (lock: string) => `pacca cannot make the workspace lock '${lock}'`,
  },
  "not-directory": {
    fix: (lock: string) => `move '${lock}' aside`,
    why: (lock: string) =>
      `'${lock}' is not a directory, so it cannot be the workspace lock`,
  },
} as const satisfies Record<
  LockUnusableReason,
  {
    readonly fix: (lock: string) => string;
    readonly why: (lock: string) => string;
  }
>;

type NoCheckout = ProblemFields["PACCA_NO_CHECKOUT"];

type CheckoutWhy = {
  readonly [Kind in CheckoutReasonKind]: (
    fields: NoCheckout,
    reason: CheckoutReason<Kind>
  ) => string;
};

const cloneOn = (on: string | null) =>
  on === null ? "with no branch checked out" : `on '${on}'`;

const CHECKOUT_WHY: CheckoutWhy = {
  "clone-on": ({ branch, repo }, { on }) =>
    `${repo} is a plain clone ${cloneOn(on)}, and \`pacca link\` can point it only at the branch it is on, not '${branch}'`,
  "no-branch": ({ branch, repo }) =>
    `${repo} has no branch '${branch}': neither a local branch nor origin/${branch} as of the last fetch`,
  "no-clone": ({ dir, repo }) => `${repo} has no clone at '${dir}'`,
  "worktree-gone": ({ branch, repo }, { locked, worktree }) =>
    `${repo}'s worktree for '${branch}' at '${worktree}' is registered with git${locked ? " and locked" : ""}, but its directory is gone`,
};

const checkoutWhy = <Kind extends CheckoutReasonKind>(
  fields: NoCheckout,
  reason: CheckoutReason<Kind>
) => CHECKOUT_WHY[reason.kind](fields, reason);

const SYNC_DOES = {
  "clone-on": "switches the clone to it",
  "no-branch": "fetches it",
  "no-clone": "clones the repository",
} as const satisfies Record<
  Exclude<CheckoutReasonKind, "worktree-gone">,
  string
>;

const pruneIn = (dir: string) =>
  shellCommand(["git", "-C", dir, "worktree", "prune"]);

const goneWorktreeFix = (
  dir: string,
  { locked, worktree }: CheckoutReason<"worktree-gone">
) =>
  locked
    ? `mount the drive or network share that holds '${worktree}', or, if it is gone for good, run \`${shellCommand(["git", "-C", dir, "worktree", "unlock", worktree])}\` and \`${pruneIn(dir)}\``
    : `run \`${pruneIn(dir)}\``;

const syncUsing = (repo: string, branch: string) =>
  shellCommand(["pacca", "sync", repo, "--use", [repo, branch].join("=")]);

type NamedKind = Exclude<ServiceReasonKind, "unknown">;

type ServiceWhy = {
  readonly [Kind in NamedKind]: (reason: ServiceReason<Kind>) => string;
};

const SERVICE_WHY: ServiceWhy = {
  "no-service": ({ repo }) =>
    `no service in the compose file builds from ${repo}`,
  several: ({ built, repo }) =>
    `several services build from ${repo}: ${listOf(built)}`,
};

const serviceWhy = <Kind extends NamedKind>(reason: ServiceReason<Kind>) =>
  SERVICE_WHY[reason.kind](reason);

const servicesFix = (services: readonly string[]) =>
  services.length === 0
    ? "add a service to pacca-control-plane's compose file"
    : `name one of the compose file's services: ${listOf(services)}`;

const again = (variant: string) => `then run \`pacca ${variant}\` again`;

const unsyncedRepos = (reason: NotSyncedReason) =>
  reason.kind === "never" ? [] : reason.repos;

const didYouMean = (closest: string | null, rest: string) =>
  closest === null
    ? rest
    : `did you mean '${closest}'? ${rest.charAt(0).toUpperCase()}${rest.slice(1)}`;

const EXAMPLE_REPO = "pacca-cortex-api";

const EXAMPLE_WORKSPACE = "/home/you/pacca";

const EXAMPLE_REPO_DIR = "/home/you/pacca/pacca-cortex-api";

const EXAMPLE_COMPOSE_FILE =
  "/home/you/pacca/pacca-control-plane/dev/docker-compose.yml";

const triesOf = (tries: number) =>
  tries > 1 ? ` on each of ${tries} tries` : "";

const SHOWN_ENTRIES = 5;

const entriesOf = (entries: readonly string[]) => {
  const shown = entries.slice(0, SHOWN_ENTRIES).map((name) => `'${name}'`);
  const more = entries.length - shown.length;

  return listOf(more > 0 ? [...shown, `${more} more`] : shown);
};

const MAKE_WORKSPACE = {
  failed: {
    fix: (source: string) =>
      `fix what the cause below says, or give ${source} another directory`,
    why: (named: string) => `${named} does not exist, and pacca cannot make it`,
  },
  "not-directory": {
    fix: (source: string) =>
      `give ${source} a directory that is missing, empty, or a workspace`,
    why: (named: string) => `${named} is not a directory`,
  },
  occupied: {
    fix: (source: string) =>
      `give ${source} a directory that is missing, empty, or a workspace, or move those entries aside`,
    why: (named: string, { entries }: MakeWorkspaceReason<"occupied">) =>
      `${named} is not a workspace, and pacca makes one only in a directory that is missing, empty, or left by a sync that failed, but it holds ${entriesOf(entries)}`,
  },
} as const;

const makeWorkspaceWhy = (named: string, reason: MakeWorkspaceReason) =>
  reason.kind === "occupied"
    ? MAKE_WORKSPACE.occupied.why(named, reason)
    : MAKE_WORKSPACE[reason.kind].why(named);

const branchMissingWhy = (
  { branch, repo }: { readonly branch: string; readonly repo: string },
  reason: BranchMissingReason
) =>
  reason.kind === "pinned"
    ? `${repo}: the branch '${branch}' it was pinned to is neither on origin nor a local branch`
    : `${repo}: origin has neither '${branch}' nor the fallback '${reason.fallback}'`;

const cloneUnusableWhy = (
  { dir, repo }: { readonly dir: string; readonly repo: string },
  reason: CloneUnusableReason
) =>
  reason.kind === "not-repository"
    ? `${repo}: '${dir}' exists but is not a git repository`
    : `${repo}: origin has '${reason.branch}', but the clone at '${dir}' did not fetch it, so it may be a single-branch or shallow clone`;

const pathFaultWhy = (fault: PathFault) => {
  if (fault.kind === "missing") {
    return `${fault.service}'s build context '${fault.path}' is not a directory`;
  }

  const { checkout, repo } = fault.place;

  const leadsTo =
    checkout === null
      ? "its link leads to, since the link leads nowhere"
      : `its link leads to, '${checkout}'`;

  return `${fault.service}'s ${fault.what} '${fault.path}' is in ${repo}'s directory, but not in the checkout ${leadsTo}`;
};

const pathFaultFix = ({
  fault,
  file,
  readsVariables,
}: ProblemFields["PACCA_COMPOSE_PATH_WRONG"]) => {
  if (!readsVariables) {
    return "update pacca-control-plane, whose compose file reads no checkout variable, so it is older than them: run `pacca sync pacca-control-plane`";
  }

  if (fault.kind === "missing") {
    return `write ${fault.service}'s build context in '${file}' as \`\${PACCA_<X>_DIR:-../pacca-<x>}\`, where pacca-<x> is the repository it builds`;
  }

  const { repo } = fault.place;

  return `write that path in pacca-control-plane's compose file as \`\${${variableOf(repo)}:-../${repo}}\``;
};

const quoted = (text: string) => `'${text}'`;

type SessionKeyWhy = {
  readonly [Kind in SessionKeyReasonKind]: (
    script: string,
    reason: SessionKeyReason<Kind>
  ) => string;
};

const SESSION_KEY_WHY: SessionKeyWhy = {
  failed: (script, reason) =>
    `the session key script '${script}' ${endingOf(reason)}${lastWords(reason.tail)}`,
  incomplete: (script, { missing }) =>
    `the session key script '${script}' ran, but ${listOf(missing.map(quoted))} ${missing.length === 1 ? "is" : "are"} still missing`,
  "no-script": (script) =>
    `a session key file the compose config reads is missing, and there is no executable '${script}' to make it`,
};

const sessionKeyWhy = <Kind extends SessionKeyReasonKind>(
  script: string,
  reason: SessionKeyReason<Kind>
) => SESSION_KEY_WHY[reason.kind](script, reason);

const SESSION_KEY_FIX = {
  failed:
    "fix what the script printed above. When only one of the two key files exists, the script refuses: remove it, and the script makes both",
  incomplete: "check that the script makes both key files",
  "no-script":
    "is pacca-control-plane on its default branch? `pacca status pacca-control-plane` shows its branch, and `pacca sync pacca-control-plane` puts it there",
} as const satisfies Record<SessionKeyReasonKind, string>;

type Ahead = ProblemFields["PACCA_DATABASE_AHEAD"];

const aheadWhy = ({ defined, repo, revision, service }: Ahead) => {
  const checkout = repo === null ? "this checkout" : `this checkout of ${repo}`;
  const holds = `${service}: the database holds the migration '${revision}', which ${checkout} does not have, so it came from another branch`;

  return defined === null
    ? holds
    : `${holds}. The worktree '${defined.dir}', on '${defined.branch}', defines it`;
};

const downgradeIn = (service: string, target: string | null) =>
  `\`pacca compose run --rm --no-deps ${service} alembic downgrade ${target ?? "<revision>"}\`${target === null ? " with a revision this checkout also has" : ""}`;

const resetOf = (database: Ahead["database"]) => {
  if (database === null) {
    return "reset the database it uses";
  }

  const { service, volumes } = database;

  return volumes.length === 0
    ? `reset the database with \`pacca compose rm --stop --force --volumes ${service}\``
    : `reset the database with \`pacca down\` and \`${shellCommand(["docker", "volume", "rm", ...volumes])}\``;
};

const aheadFix = ({
  current,
  database,
  defined,
  repo,
  service,
  variant,
}: Ahead) => {
  const named = repo ?? "the repository";

  const goBack =
    defined === null
      ? `link ${named} to the branch that added it with \`pacca link ${named} <branch>\``
      : `link ${named} to that worktree with \`pacca link ${named} ${defined.branch}\``;

  const comeBack =
    current === null
      ? `link ${named} back`
      : `run \`pacca link ${named} ${current}\``;

  return `do one of two things. Either ${goBack}, run ${downgradeIn(service, defined?.target ?? null)} there, then ${comeBack} and \`pacca ${variant}\` again. Or ${resetOf(database)}, which deletes every service's data in it, then run \`pacca ${variant}\` and seed it again`;
};

const envFilesWhy = (missing: readonly MissingEnvFile[]) =>
  missing
    .map((each) => `. ${missingEnvFileText(each, quoted(each.file))}`)
    .join("");

const envFilesFix = (missing: readonly MissingEnvFile[]) =>
  missing.length === 0
    ? ""
    : `, make each missing env file named above that a service needs`;

const logsOf = (services: readonly string[]) =>
  `see why in the log above, or with \`${shellCommand(["pacca", "logs", ...services])}\``;

const pageAt = ({ label, service, url }: Page) =>
  `${label} at ${url} (service ${service})`;

const notUpWhy = (services: readonly ServiceStatus[]) =>
  listOf(services.map((service) => `${service.name} ${reasonOf(service)}`));

const STOP_ELSEWHERE =
  "if the stack runs from another workspace, stop it with `pacca -C <workspace> down`";

type Text<Code extends ProblemCode> = (fields: ProblemFields[Code]) => string;

interface Entry<Code extends ProblemCode> {
  readonly example: Problem<Code>;
  readonly fix: Text<Code>;
  readonly why: Text<Code>;
}

type Entries = { readonly [Code in ProblemCode]: Entry<Code> };

export const ENTRIES: Entries = {
  PACCA_BRANCH_MISSING: {
    example: {
      branch: BranchSchema.parse("dev"),
      code: "PACCA_BRANCH_MISSING",
      reason: { fallback: BranchSchema.parse("main"), kind: "neither" },
      repo: EXAMPLE_REPO,
      variant: "sync",
    },
    fix: ({ branch, reason, repo, variant }) =>
      reason.kind === "pinned"
        ? `check the branch given for ${repo} in --use or PACCA_USE, or push '${branch}' to origin, ${again(variant)}`
        : `set PACCA_BRANCH to a branch origin has, or pass \`--use ${repo}=<branch>\``,
    why: (fields) => branchMissingWhy(fields, fields.reason),
  },
  PACCA_CANNOT_MAKE_WORKSPACE: {
    example: {
      code: "PACCA_CANNOT_MAKE_WORKSPACE",
      dir: "/home/you/notes",
      from: "flag",
      reason: { entries: ["todo.txt"], kind: "occupied" },
    },
    fix: ({ from, reason }) =>
      MAKE_WORKSPACE[reason.kind].fix(WORKSPACE_SOURCE[from]),
    why: ({ dir, from, reason }) =>
      makeWorkspaceWhy(`'${dir}', from ${WORKSPACE_SOURCE[from]},`, reason),
  },
  PACCA_CANNOT_WRITE: {
    example: {
      action: "write",
      code: "PACCA_CANNOT_WRITE",
      dir: "/home/you/.local/bin",
      file: "/home/you/.local/bin/pacca",
      variant: "setup",
    },
    fix: ({ action, dir, variant }) =>
      `make sure you can ${action === "write" ? "write files in" : "remove files from"} '${dir}', ${again(variant)}`,
    why: ({ action, file }) => `pacca cannot ${action} '${file}'`,
  },
  PACCA_CLONE_UNUSABLE: {
    example: {
      code: "PACCA_CLONE_UNUSABLE",
      dir: EXAMPLE_REPO_DIR,
      reason: { kind: "not-repository" },
      repo: EXAMPLE_REPO,
      variant: "sync",
    },
    fix: ({ dir, reason, variant }) =>
      `move '${dir}' aside, ${again(variant)}${reason.kind === "missing-branch" ? ", which clones it afresh" : ""}`,
    why: (fields) => cloneUnusableWhy(fields, fields.reason),
  },
  PACCA_COMPOSE_FAILED: {
    example: {
      args: ["ps", "--all", "--format", "json"],
      code: "PACCA_COMPOSE_FAILED",
      exit: 1,
      signal: null,
      tail: ["no such service: backend"],
      variant: "ps",
    },
    fix: ({ variant }) => `fix what compose reports above, ${again(variant)}`,
    why: (fields) =>
      `\`${shellCommand(["docker", "compose", ...fields.args])}\` ${endingOf(fields)}${lastWords(fields.tail)}`,
  },
  PACCA_COMPOSE_UNREADABLE: {
    example: {
      code: "PACCA_COMPOSE_UNREADABLE",
      reason: {
        exit: 1,
        file: "/home/you/pacca/pacca-control-plane/dev/docker-compose.yml",
        kind: "refused",
        signal: null,
      },
      variant: "ps",
    },
    fix: ({ reason, variant }) =>
      reason.kind === "bad-shape"
        ? COMPOSE_FIX[reason.kind]
        : `${COMPOSE_FIX[reason.kind]}, ${again(variant)}`,
    why: ({ reason }) => composeWhy(reason),
  },
  PACCA_COMPOSE_PATH_WRONG: {
    example: {
      code: "PACCA_COMPOSE_PATH_WRONG",
      fault: {
        kind: "outside",
        path: EXAMPLE_REPO_DIR,
        place: {
          checkout: `${EXAMPLE_REPO_DIR}/dev`,
          dir: EXAMPLE_REPO_DIR,
          repo: EXAMPLE_REPO,
        },
        service: "backend",
        what: "build context",
      },
      file: EXAMPLE_COMPOSE_FILE,
      readsVariables: true,
      variant: "up",
    },
    fix: (fields) => `${pathFaultFix(fields)}, ${again(fields.variant)}`,
    why: ({ fault }) => pathFaultWhy(fault),
  },
  PACCA_DATABASE_AHEAD: {
    example: {
      code: "PACCA_DATABASE_AHEAD",
      current: "dev",
      database: {
        service: "postgres",
        volumes: ["pacca-control-plane_postgres_data"],
      },
      defined: {
        branch: "feature/login",
        dir: `${EXAMPLE_REPO_DIR}/feature_login`,
        target: "f6c3d9a2b8e4",
      },
      repo: EXAMPLE_REPO,
      revision: "112f27be4656",
      service: "backend",
      variant: "migrate",
    },
    fix: aheadFix,
    why: aheadWhy,
  },
  PACCA_DATABASE_DID_NOT_START: {
    example: {
      code: "PACCA_DATABASE_DID_NOT_START",
      exit: 1,
      service: "postgres",
      signal: null,
      tail: ["container pacca-control-plane-postgres-1 is unhealthy"],
      variant: "migrate",
    },
    fix: ({ service, variant }) =>
      `see why with \`pacca logs ${service}\`, ${again(variant)}`,
    why: (fields) =>
      `the database service ${fields.service} did not start: \`docker compose up -d --wait ${fields.service}\` ${endingOf(fields)}${lastWords(fields.tail)}`,
  },
  PACCA_DOCKER_DAEMON_DOWN: {
    example: { code: "PACCA_DOCKER_DAEMON_DOWN", variant: "ps" },
    fix: ({ variant }) => `${START_DAEMON}, ${again(variant)}`,
    why: ({ variant }) => `${DAEMON_DOWN}, and \`pacca ${variant}\` needs it`,
  },
  PACCA_DOCTOR_FAILED: {
    example: { checks: ["settings", "workspace"], code: "PACCA_DOCTOR_FAILED" },
    fix: () => "follow each failed check's fix, then run `pacca doctor` again",
    why: ({ checks }) => {
      const names = listOf(checks.map((id) => `'${id}'`));

      return `the doctor check${checks.length === 1 ? "" : "s"} ${names} failed`;
    },
  },
  PACCA_GIT_FAILED: {
    example: {
      args: ["status", "--porcelain=v2", "--branch", "-z"],
      code: "PACCA_GIT_FAILED",
      dir: "/home/you/pacca/pacca-cortex-api/dev",
      exit: 128,
      repo: EXAMPLE_REPO,
      signal: null,
      tail: [
        "fatal: not a git repository (or any of the parent directories): .git",
      ],
      variant: "status",
    },
    fix: ({ repo, variant }) =>
      `fix what git reported for ${repo}, then run \`pacca ${variant}\` again`,
    why: (fields) =>
      `${fields.repo}: \`${shellCommand(["git", ...fields.args])}\` in '${fields.dir}' ${endingOf(fields)}${lastWords(fields.tail)}`,
  },
  PACCA_GIT_NETWORK_FAILED: {
    example: {
      args: ["fetch", "-q", "--prune", "origin"],
      code: "PACCA_GIT_NETWORK_FAILED",
      dir: EXAMPLE_REPO_DIR,
      exit: 128,
      repo: EXAMPLE_REPO,
      signal: null,
      tail: [
        "fatal: unable to access 'https://github.com/EMIDS-Data-AI-Engineering/pacca-cortex-api.git/': Could not resolve host: github.com",
      ],
      tries: 3,
      variant: "sync",
    },
    fix: ({ variant }) =>
      `check the network, and that git can reach origin with your credentials, ${again(variant)}`,
    why: (fields) =>
      `${fields.repo}: \`${shellCommand(["git", ...fields.args])}\` in '${fields.dir}' ${endingOf(fields)}${triesOf(fields.tries)}: ${gitWords(fields.tail)}`,
  },
  PACCA_IMAGE_BUILD_FAILED: {
    example: {
      args: ["docker", "compose", "build", "backend", "synapse_backend"],
      code: "PACCA_IMAGE_BUILD_FAILED",
      exit: 17,
      signal: null,
      tail: [
        'failed to solve: process "/bin/sh -c pip install -r requirements.txt" did not complete successfully: exit code: 1',
      ],
      variant: "migrate",
    },
    fix: ({ variant }) => `fix what the build printed above, ${again(variant)}`,
    why: (fields) =>
      `\`${shellCommand(fields.args)}\` ${endingOf(fields)}${lastWords(fields.tail)}`,
  },
  PACCA_INSTALL_FAILED: {
    example: {
      code: "PACCA_INSTALL_FAILED",
      command: ["npm", "ci"],
      exit: 1,
      kind: "node",
      repo: "pacca-cortex-ui",
      signal: null,
      tail: [
        "npm error `npm ci` can only install packages when your package.json and package-lock.json are in sync.",
      ],
      variant: "install",
    },
    fix: ({ command, repo, variant }) =>
      `fix what ${command[0] ?? "the tool"} reported above for ${repo}, then run \`pacca ${variant} ${repo}\``,
    why: (fields) =>
      `${fields.repo}: \`${shellCommand(fields.command)}\` ${endingOf(fields)}${lastWords(fields.tail)}`,
  },
  PACCA_INVALID_CONFIG: {
    example: {
      code: "PACCA_INVALID_CONFIG",
      file: "/home/you/.config/pacca/config.json",
      reason: {
        expected: "branch",
        json: '"feature/"',
        key: "branch",
        kind: "bad-value",
      },
    },
    fix: () => "fix it, or delete it and run `pacca setup` again",
    why: ({ file, reason }) => `config file '${file}' ${configWhy(reason)}`,
  },
  PACCA_INVALID_PYPROJECT: {
    example: {
      code: "PACCA_INVALID_PYPROJECT",
      fault: { column: 9, detail: "illegal character in key", line: 1 },
      file: "/home/you/pacca/pacca-requirements/dev/pyproject.toml",
      repo: "pacca-requirements",
      variant: "install",
    },
    fix: ({ file, repo, variant }) =>
      `fix '${file}', then run \`pacca ${variant} ${repo}\``,
    why: ({ fault, file, repo }) =>
      `${repo}: '${file}' is not valid TOML: ${fault.detail}, at line ${fault.line}, column ${fault.column}`,
  },
  PACCA_INVALID_SETTING: {
    example: {
      code: "PACCA_INVALID_SETTING",
      from: "variable",
      name: "PACCA_JOBS",
      reason: { kind: "jobs" },
      value: "0",
    },
    fix: ({ from, name, reason }) => {
      if (reason.kind === "repo") {
        return reposFix(reason.closest);
      }

      if (reason.kind === "not-named") {
        return `name ${reason.repo} as well, or leave out that ${name}`;
      }

      return from === "variable"
        ? `set ${name} to ${EXPECTED[reason.kind]}, or unset it`
        : `give ${name} ${EXPECTED[reason.kind]}`;
    },
    why: ({ from, name, reason, value }) => {
      const given = `${from === "variable" ? "variable " : ""}${name} '${value}'`;

      if (reason.kind === "repo") {
        return `${given} names no repository pacca knows`;
      }

      return reason.kind === "not-named"
        ? `${given} is for ${reason.repo}, which is not among the repositories named`
        : `${given} is not ${EXPECTED[reason.kind]}`;
    },
  },
  PACCA_LAUNCHER_NOT_PACCAS: {
    example: {
      code: "PACCA_LAUNCHER_NOT_PACCAS",
      launcher: "/home/you/.local/bin/pacca",
      variant: "setup",
    },
    fix: ({ launcher, variant }) =>
      `move '${launcher}' aside, ${again(variant)}`,
    why: ({ launcher }) =>
      `'${launcher}' is not a launcher \`pacca setup\` made, so setup leaves it alone and saves nothing`,
  },
  PACCA_LINK_BLOCKED: {
    example: {
      code: "PACCA_LINK_BLOCKED",
      link: "/home/you/pacca/.pacca/checkouts/pacca-cortex-api",
      variant: "link",
    },
    fix: ({ link, variant }) => `move '${link}' aside, ${again(variant)}`,
    why: ({ link }) =>
      `'${link}' is not a symlink, so pacca cannot point it at a checkout`,
  },
  PACCA_LOCK_HELD: {
    example: {
      code: "PACCA_LOCK_HELD",
      holder: 48_213,
      lock: "/home/you/pacca/.pacca/lock",
      variant: "up",
    },
    fix: ({ variant }) => `wait for that run to finish, ${again(variant)}`,
    why: ({ holder, lock }) =>
      holder === null
        ? `another pacca run is taking the workspace lock '${lock}'`
        : `another pacca run, pid ${holder}, holds the workspace lock '${lock}'`,
  },
  PACCA_LOCK_UNUSABLE: {
    example: {
      code: "PACCA_LOCK_UNUSABLE",
      lock: "/home/you/pacca/.pacca/lock",
      reason: "not-directory",
      variant: "up",
    },
    fix: ({ lock, reason, variant }) =>
      `${LOCK_UNUSABLE[reason].fix(lock)}, ${again(variant)}`,
    why: ({ lock, reason }) => LOCK_UNUSABLE[reason].why(lock),
  },
  PACCA_MIGRATION_FAILED: {
    example: {
      code: "PACCA_MIGRATION_FAILED",
      command: ["alembic", "upgrade", "head"],
      exit: 1,
      service: "code",
      signal: null,
      tail: [
        'sqlalchemy.exc.ProgrammingError: relation "widgets" does not exist',
      ],
      variant: "migrate",
    },
    fix: ({ service, variant }) =>
      `fix what ${service}'s migration printed above, ${again(variant)}`,
    why: (fields) =>
      `${fields.service}: its migration \`${shellCommand(fields.command)}\` ${endingOf(fields)}${lastWords(fields.tail)}`,
  },
  PACCA_NODE_UNUSABLE: {
    example: {
      code: "PACCA_NODE_UNUSABLE",
      reason: { kind: "old", version: "v22.12.0" },
    },
    fix: () => `${INSTALL_NODE}, then run the pacca command again`,
    why: ({ reason }) =>
      reason.kind === "missing"
        ? `${TOOLS.node.missing}, and ${NEEDS_NODE}`
        : `the node on PATH is version '${reason.version}', and ${NEEDS_NODE}`,
  },
  PACCA_NO_CHECKOUT: {
    example: {
      branch: BranchSchema.parse("feature/login"),
      code: "PACCA_NO_CHECKOUT",
      dir: EXAMPLE_REPO_DIR,
      reason: { kind: "no-branch" },
      repo: EXAMPLE_REPO,
      variant: "link",
    },
    fix: ({ branch, dir, reason, repo, variant }) =>
      reason.kind === "worktree-gone"
        ? `${goneWorktreeFix(dir, reason)}, ${again(variant)}`
        : `run \`${syncUsing(repo, branch)}\`, which ${SYNC_DOES[reason.kind]} and links it`,
    why: (fields) => checkoutWhy(fields, fields.reason),
  },
  PACCA_NOT_IGNORED: {
    example: {
      checkout: "/home/you/pacca/pacca-cortex-ui/dev",
      code: "PACCA_NOT_IGNORED",
      dir: "node_modules",
      repo: "pacca-cortex-ui",
      variant: "install",
    },
    fix: ({ checkout, dir, repo, variant }) =>
      `add \`${dir}/\` to the .gitignore in '${checkout}', or to git's info/exclude file, then run \`pacca ${variant} ${repo}\``,
    why: ({ checkout, dir, repo }) =>
      `${repo}: git does not ignore ${dir}/ in '${checkout}', so installing there would leave untracked files`,
  },
  PACCA_NOTHING_TO_STOP: {
    example: {
      code: "PACCA_NOTHING_TO_STOP",
      reason: { kind: "no-checkout" },
      workspace: EXAMPLE_WORKSPACE,
    },
    fix: ({ reason }) =>
      reason.kind === "missing"
        ? `${COMPOSE_FIX.missing}, then run \`pacca down\` again. Or, ${STOP_ELSEWHERE}`
        : STOP_ELSEWHERE,
    why: ({ reason, workspace }) =>
      `there is nothing to stop in the workspace '${workspace}': ${composeWhy(reason)}`,
  },
  PACCA_NOT_SYNCED: {
    example: {
      code: "PACCA_NOT_SYNCED",
      reason: { kind: "some", repos: ["pacca-cortex-api"] },
      variant: "install",
      workspace: EXAMPLE_WORKSPACE,
    },
    fix: ({ reason, variant }) =>
      variant === "up" && reason.kind === "never"
        ? "run `pacca up --sync`"
        : `run \`${shellCommand(["pacca", "sync", ...unsyncedRepos(reason)])}\`, ${again(variant)}`,
    why: ({ reason, workspace }) =>
      reason.kind === "never"
        ? `no repository in the workspace '${workspace}' has a checkout, so it was never synced`
        : `${listOf(reason.repos)} ${reason.repos.length === 1 ? "has" : "have"} no checkout in the workspace '${workspace}'`,
  },
  PACCA_NO_WORKSPACE: {
    example: {
      chosen: { dir: EXAMPLE_WORKSPACE, from: "flag", state: "other" },
      code: "PACCA_NO_WORKSPACE",
      cwd: "/home/you",
      mayMake: false,
    },
    fix: ({ mayMake }) =>
      mayMake
        ? "name a directory with -C <dir> to make a workspace there, or run `pacca setup` inside a workspace to save it"
        : "name a workspace with -C <dir>, or run `pacca setup` inside one to save it",
    why: ({ chosen, cwd }) => {
      if (chosen === null) {
        return `no workspace at or above '${cwd}', and none was given or saved`;
      }

      const named = `'${chosen.dir}', from ${WORKSPACE_SOURCE[chosen.from]},`;

      return chosen.state === "missing"
        ? `${named} does not exist`
        : `${named} is not a workspace: a workspace holds .pacca/checkouts/ or a clone of a repository in the table`;
    },
  },
  PACCA_PAGE_SILENT: {
    example: {
      code: "PACCA_PAGE_SILENT",
      missingEnvFiles: [],
      pages: [
        {
          label: "Cortex UI",
          service: "frontend",
          url: "http://localhost:3015",
        },
      ],
      tries: 20,
      variant: "up",
    },
    fix: ({ missingEnvFiles, pages, variant }) =>
      `${logsOf(pages.map(({ service }) => service))}${envFilesFix(missingEnvFiles)}, ${again(variant)}`,
    why: ({ missingEnvFiles, pages, tries }) =>
      `the ${pages.length === 1 ? "page" : "pages"} ${listOf(pages.map(pageAt))} did not answer in ${tries} tries a second apart${envFilesWhy(missingEnvFiles)}`,
  },
  PACCA_SCHEMAS_FAILED: {
    example: {
      code: "PACCA_SCHEMAS_FAILED",
      exit: 1,
      schemas: ["code_connector", "work_items"],
      service: "postgres",
      signal: null,
      tail: [
        'psql: error: connection to server on socket "/var/run/postgresql/.s.PGSQL.5432" failed: No such file or directory',
      ],
      variant: "migrate",
    },
    fix: ({ variant }) => `fix what psql printed above, ${again(variant)}`,
    why: (fields) =>
      `${fields.service}: creating the schema${fields.schemas.length === 1 ? "" : "s"} ${listOf(fields.schemas)} failed: psql ${endingOf(fields)}${lastWords(fields.tail)}`,
  },
  PACCA_SERVICE_NOT_UP: {
    example: {
      code: "PACCA_SERVICE_NOT_UP",
      exit: 1,
      missingEnvFiles: [],
      services: [
        {
          exitCode: 1,
          health: null,
          name: "backend",
          repo: EXAMPLE_REPO,
          state: "restarting",
          up: false,
        },
      ],
      signal: null,
      tail: [
        "dependency failed to start: container pacca-control-plane-backend-1 is unhealthy",
      ],
      variant: "up",
    },
    fix: ({ missingEnvFiles, services, variant }) =>
      services.length === 0
        ? `see which service is not up with \`pacca ps\` and why with \`pacca logs <service>\`${envFilesFix(missingEnvFiles)}, ${again(variant)}`
        : `${logsOf(services.map(({ name }) => name))}${envFilesFix(missingEnvFiles)}, ${again(variant)}`,
    why: (fields) =>
      fields.services.length === 0
        ? `\`docker compose up -d --wait\` ${endingOf(fields)}${lastWords(fields.tail)}, but pacca found no service that is not up${envFilesWhy(fields.missingEnvFiles)}`
        : `the stack did not come up: ${notUpWhy(fields.services)}${envFilesWhy(fields.missingEnvFiles)}`,
  },
  PACCA_SESSION_KEY_FAILED: {
    example: {
      code: "PACCA_SESSION_KEY_FAILED",
      reason: { kind: "no-script" },
      script:
        "/home/you/pacca/pacca-control-plane/dev/scripts/local-session-key",
      variant: "up",
    },
    fix: ({ reason, variant }) =>
      `${SESSION_KEY_FIX[reason.kind]}, ${again(variant)}`,
    why: ({ reason, script }) => sessionKeyWhy(script, reason),
  },
  PACCA_TOOL_MISSING: {
    example: {
      code: "PACCA_TOOL_MISSING",
      repos: [],
      tool: "git",
      variant: "status",
    },
    fix: ({ repos, tool, variant }) =>
      repos.length === 0
        ? `install ${TOOLS[tool].product}, ${again(variant)}`
        : `install ${TOOLS[tool].product}, then run \`pacca ${variant} ${repos.join(" ")}\``,
    why: ({ repos, tool, variant }) => {
      const entry: { readonly missing: string; readonly purpose?: string } =
        TOOLS[tool];

      const purpose = entry.purpose === undefined ? "" : ` ${entry.purpose}`;
      const needs = `${entry.missing}, and \`pacca ${variant}\` needs it${purpose}`;

      return repos.length === 0 ? needs : `${needs} for ${listOf(repos)}`;
    },
  },
  PACCA_UNEXPECTED: {
    example: {
      cause: new TypeError(
        "Cannot read properties of undefined (reading 'name')"
      ),
      code: "PACCA_UNEXPECTED",
    },
    fix: () => "report it as a bug in pacca, with all of this output",
    why: () => "pacca stopped on an error it did not expect",
  },
  PACCA_UNKNOWN_CHECKOUT_VARIABLE: {
    example: {
      code: "PACCA_UNKNOWN_CHECKOUT_VARIABLE",
      file: EXAMPLE_COMPOSE_FILE,
      repo: "pacca-nobody",
      variable: "PACCA_NOBODY_DIR",
      variant: "up",
    },
    fix: ({ repo, variable, variant }) =>
      `add ${repo} to pacca's repository table, or take ${variable} out of pacca-control-plane's compose file, ${again(variant)}`,
    why: ({ file, repo, variable }) =>
      `the compose file '${file}' reads ${variable}, which names ${repo}, a repository that is not in pacca's table`,
  },
  PACCA_UNKNOWN_COMMAND: {
    example: {
      closest: "status",
      code: "PACCA_UNKNOWN_COMMAND",
      name: "statsu",
    },
    fix: ({ closest }) =>
      didYouMean(closest, "`pacca --help` lists every command"),
    why: ({ name }) => `unknown command '${name}'`,
  },
  PACCA_UNKNOWN_REPO: {
    example: {
      closest: "cortex-api",
      code: "PACCA_UNKNOWN_REPO",
      name: "cortx-api",
    },
    fix: ({ closest }) => reposFix(closest),
    why: ({ name }) => `unknown repository '${name}'`,
  },
  PACCA_UNKNOWN_SERVICE: {
    example: {
      code: "PACCA_UNKNOWN_SERVICE",
      name: "backnd",
      reason: { kind: "unknown" },
      services: ["backend", "frontend", "mail", "postgres"],
    },
    fix: ({ reason, services }) =>
      reason.kind === "several"
        ? `name one of them: ${choiceOf(reason.built)}`
        : servicesFix(services),
    why: ({ name, reason }) =>
      reason.kind === "unknown"
        ? `unknown service '${name}'`
        : serviceWhy(reason),
  },
  PACCA_UNSUPPORTED_PLATFORM: {
    example: { code: "PACCA_UNSUPPORTED_PLATFORM", platform: "win32" },
    fix: () => "run pacca inside WSL 2",
    why: () => "pacca runs on macOS and Linux, not on Windows itself",
  },
  PACCA_USAGE: {
    example: {
      code: "PACCA_USAGE",
      command: "status",
      detail: "unknown option '--colour'",
    },
    fix: ({ command }) =>
      command === null
        ? "run `pacca --help` to see the commands and options"
        : `run \`pacca ${command} --help\` to see how to use it`,
    why: ({ detail }) => detail,
  },
};

export const createCatalog = (docsFile?: URL) =>
  defineDiagnostics({
    codes: ENTRIES,
    docsBase: (code) =>
      docsFile === undefined
        ? undefined
        : `${docsFile.href}#${code.toLowerCase()}`,
  });

type Handles = {
  readonly [Code in ProblemCode]: (
    problem: Problem<Code>
  ) => Diagnostic<undefined, Code>;
};

export const toDiagnostic = <Code extends ProblemCode>(
  catalog: Handles,
  problem: Problem<Code>
) => catalog[problem.code](problem);

export const explain = <Code extends ProblemCode>(problem: Problem<Code>) => {
  const { fix, why } = ENTRIES[problem.code];

  return { fix: fix(problem), why: why(problem) };
};
