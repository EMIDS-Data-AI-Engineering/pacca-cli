import { openStack } from "../adapters/compose.ts";
import { OLDEST_COMPOSE, readDocker } from "../adapters/docker.ts";
import { readGitVersion } from "../adapters/git.ts";
import { readCheckoutTexts } from "../adapters/install-files.ts";
import { launcherPlace, readLauncher } from "../adapters/launcher.ts";
import { readLinks } from "../adapters/links.ts";
import { readLock } from "../adapters/lock.ts";
import { readNodeVersion } from "../adapters/node.ts";
import type { Runner } from "../adapters/run.ts";
import { explain } from "../diagnostics/catalog.ts";
import type { Tolerable } from "../domain/commands.ts";
import { listOf, shellCommand } from "../domain/format.ts";
import { serviceStates } from "../domain/health.ts";
import { INSTALL_NODE, NEEDS_NODE, OLDEST_NODE } from "../domain/launcher.ts";
import { STALE_AFTER_MS } from "../domain/lock.ts";
import { PaccaError } from "../domain/problems.ts";
import type { Problem, Problems } from "../domain/problems.ts";
import { imageNodeMajor, recipesOf } from "../domain/recipes.ts";
import type { Recipe } from "../domain/recipes.ts";
import type { RepoName } from "../domain/repos.ts";
import type { Check, CheckId, DoctorResult } from "../domain/results.ts";
import { sessionKeyNeed } from "../domain/session-key.ts";
import { LOCAL_READS } from "../domain/settings.ts";
import type { Env } from "../domain/settings.ts";
import { verdictOf } from "../domain/stack-up.ts";
import { DAEMON_DOWN, START_DAEMON, TOOLS } from "../domain/tools.ts";
import type { Program } from "../domain/tools.ts";
import { WORKSPACE_SOURCE } from "../domain/workspace.ts";
import type { WorkspaceLookup } from "../domain/workspace.ts";
import { mapInPool } from "../utils/pool.ts";

const ok = (id: CheckId, text: string) =>
  ({ id, status: "ok", summary: text, fix: null }) satisfies Check;

const notOk = (
  id: CheckId,
  status: "fail" | "warn",
  summary: string,
  fix: string
) => ({ id, status, summary, fix }) satisfies Check;

const explained = (
  id: CheckId,
  status: "fail" | "skip",
  problems: readonly Problem[]
) => {
  const each = problems.map((problem) => explain(problem));

  return {
    id,
    status,
    fix: [...new Set(each.map(({ fix }) => fix))].join("; "),
    summary: each.map(({ why }) => why).join("; "),
  } satisfies Check;
};

const AGAIN = "then run `pacca doctor` again";

const followFix = (check: CheckId) =>
  `follow the '${check}' check's fix, ${AGAIN}`;

const skippedFor = (id: CheckId, by: CheckId) =>
  ({
    id,
    fix: followFix(by),
    status: "skip",
    summary: `skipped, because the '${by}' check failed`,
  }) satisfies Check;

const gitCheck = async (runner: Runner, cwd: string) => {
  const { found, version } = await readGitVersion(runner, {
    cwd,
    variant: "doctor",
  });

  if (found === null) {
    return notOk(
      "git",
      "fail",
      `${TOOLS.git.missing}, and ${TOOLS.git.neededBy} need it`,
      `install git, ${AGAIN}`
    );
  }

  return version === null
    ? notOk(
        "git",
        "fail",
        `'${found}' is on PATH, but \`git --version\` printed no version`,
        `reinstall git, ${AGAIN}`
      )
    : ok("git", `git ${version}, at '${found}'`);
};

type Docker = Awaited<ReturnType<typeof readDocker>>;

const dockerCheck = (docker: Docker) => {
  if (docker.found === null) {
    return notOk(
      "docker",
      "fail",
      `${TOOLS.docker.missing}, and ${TOOLS.docker.neededBy} need it`,
      `install ${TOOLS.docker.product}, ${AGAIN}`
    );
  }

  const { daemon, found, plugin, server } = docker;

  if (plugin?.usable === true && daemon) {
    return ok(
      "docker",
      [
        `docker at '${found}'`,
        ...(server === null ? [] : [`server ${server}`]),
        `compose plugin ${plugin.version}`,
      ].join(", ")
    );
  }

  const installPlugin = `install ${TOOLS["docker compose"].product}`;

  const faults = [
    ...(plugin === null
      ? [{ fix: installPlugin, why: TOOLS["docker compose"].missing }]
      : []),
    ...(plugin?.usable === false
      ? [
          {
            fix: installPlugin,
            why: `docker's compose plugin is version ${plugin.version}, older than ${OLDEST_COMPOSE}`,
          },
        ]
      : []),
    ...(daemon ? [] : [{ fix: START_DAEMON, why: DAEMON_DOWN }]),
  ];

  return notOk(
    "docker",
    "fail",
    faults.map(({ why }) => why).join("; "),
    `${faults.map(({ fix }) => fix).join("; ")}, ${AGAIN}`
  );
};

const attempt = async <Value>(work: () => Promise<Value>) => {
  try {
    return { ok: true, value: await work() } as const;
  } catch (error) {
    if (error instanceof PaccaError) {
      return { ok: false, problems: error.problems } as const;
    }

    throw error;
  }
};

const readStack = async ({
  docker,
  runner,
  settings,
  workspace,
}: {
  readonly docker: Check;
  readonly runner: Runner;
  readonly settings: DoctorInput["settings"];
  readonly workspace: WorkspaceLookup;
}) => {
  if (workspace.chosen?.state !== "workspace") {
    return { by: "workspace", kind: "blocked" } as const;
  }

  if (docker.status === "fail") {
    return { by: "docker", kind: "blocked" } as const;
  }

  const { dir } = workspace.chosen;

  const opened = await attempt(async () => {
    const stack = await openStack({
      runner,
      project: settings.composeProject,
      variant: "doctor",
      workspace: dir,
    });

    return { stack, config: await stack.config() };
  });

  if (!opened.ok) {
    return { kind: "unreadable", problems: opened.problems } as const;
  }

  const { config, stack } = opened.value;

  return {
    kind: "read",
    need: sessionKeyNeed(config, await stack.sessionKeys()),
    services: await attempt(async () =>
      serviceStates(config, await stack.ps(), stack.checkouts)
    ),
  } as const;
};

type StackRead = Awaited<ReturnType<typeof readStack>>;

const are = (items: readonly string[]) =>
  `${listOf(items)} ${items.length === 1 ? "is" : "are"}`;

const SESSION_KEY_TOOLS = [
  "openssl",
  "python3",
] as const satisfies readonly Program[];

interface FoundTool<Name extends Program = Program> {
  readonly found: string | null;
  readonly name: Name;
}

const findTools = async <Name extends Program>(
  runner: Runner,
  names: readonly Name[]
) =>
  await Promise.all(
    names.map(
      async (name) => ({ name, found: await runner.find(name) }) as const
    )
  );

const theyOrIt = (items: readonly string[]) =>
  items.length === 1 ? "it" : "them";

const keyToolsCheck = (tools: readonly FoundTool[], stack: StackRead) => {
  const id = "session-key-tools";

  const missing = tools.flatMap(({ found, name }) =>
    found === null ? [name] : []
  );

  if (missing.length === 0) {
    return ok(
      id,
      listOf(tools.map(({ found, name }) => `${name} at '${found}'`))
    );
  }

  const absent = `${are(missing)} not on PATH`;

  const them = theyOrIt(missing);
  const theyAre = missing.length === 1 ? "it is" : "they are";

  if (stack.kind !== "read") {
    return {
      id,
      fix: followFix(stack.kind === "blocked" ? stack.by : "stack"),
      status: "skip",
      summary: `${absent}, and whether the session key script will run is unknown until the compose config reads`,
    } satisfies Check;
  }

  const { need } = stack;

  if (need.kind === "not-read") {
    return ok(
      id,
      `${absent}, but ${theyAre} not needed now: the compose config reads no session key file`
    );
  }

  if (need.kind === "present") {
    return ok(
      id,
      `${absent}, but ${theyAre} not needed now: both session key files exist`
    );
  }

  const files = need.missing.map((file) => `'${file}'`);

  return notOk(
    id,
    "fail",
    `${absent}; ${are(files)} missing, so \`up\` will run the session key script, which needs ${them}`,
    `install ${listOf(missing.map((name) => TOOLS[name].product))}, ${AGAIN}`
  );
};

const INSTALL_TOOLS = [
  "node",
  "npm",
  "pnpm",
  "uv",
] as const satisfies readonly Program[];

type InstallToolName = (typeof INSTALL_TOOLS)[number];

interface CheckoutNeeds {
  readonly image: number | null;
  readonly needs: readonly InstallToolName[];
  readonly repo: RepoName;
}

const needsOf = (recipes: readonly Recipe[]) => [
  ...new Set(
    recipes.flatMap<InstallToolName>((recipe) =>
      recipe.kind === "node" ? ["node", recipe.tool] : [recipe.tool]
    )
  ),
];

const readNeeds = async (workspace: string) => {
  const links = await readLinks(workspace);

  const linked = links.flatMap(({ checkout, repo }) =>
    checkout === null ? [] : [{ checkout, repo }]
  );

  return await mapInPool(linked, LOCAL_READS, async ({ checkout, repo }) => {
    const texts = await readCheckoutTexts(checkout);
    const needs = needsOf(recipesOf(checkout, texts).recipes);

    return {
      needs,
      repo,
      image: needs.includes("node") ? imageNodeMajor(texts) : null,
    } satisfies CheckoutNeeds;
  });
};

const installToolsCheck = (
  tools: readonly FoundTool<InstallToolName>[],
  checkouts: readonly CheckoutNeeds[] | null,
  host: number | null
) => {
  const id = "install-tools";

  if (checkouts === null) {
    return skippedFor(id, "workspace");
  }

  const needing = (name: InstallToolName) =>
    checkouts.flatMap(({ needs, repo }) =>
      needs.includes(name) ? [repo] : []
    );

  const found = tools.flatMap(({ found: at, name }) =>
    at === null ? [] : [`${name} at '${at}'`]
  );

  const missing = tools.flatMap(({ found: at, name }) =>
    at === null ? [{ name, repos: needing(name) }] : []
  );

  const needed = missing.filter(({ repos }) => repos.length > 0);

  const spare = missing.flatMap(({ name, repos }) =>
    repos.length === 0 ? [name] : []
  );

  const mismatched =
    host === null
      ? []
      : checkouts.flatMap(({ image, repo }) =>
          image !== null && image !== host ? [{ image, repo }] : []
        );

  const summary = [
    ...(found.length === 0 ? [] : [listOf(found)]),
    ...needed.map(
      ({ name, repos }) =>
        `${TOOLS[name].missing}, and ${listOf(repos)} ${repos.length === 1 ? "needs" : "need"} it`
    ),
    ...(spare.length === 0
      ? []
      : [
          `${are(spare)} not on PATH, but no checkout needs ${theyOrIt(spare)}`,
        ]),
    ...mismatched.map(
      ({ image, repo }) =>
        `${repo}'s image runs Node ${image}, but the node on PATH is Node ${host}`
    ),
  ].join("; ");

  if (needed.length === 0 && mismatched.length === 0) {
    return ok(id, summary);
  }

  const fixes = [
    ...(needed.length === 0
      ? []
      : [`install ${listOf(needed.map(({ name }) => TOOLS[name].product))}`]),
    ...mismatched.map(
      ({ image, repo }) =>
        `run \`pacca install ${repo}\` with Node ${image} first on PATH`
    ),
  ];

  return notOk(id, "warn", summary, `${fixes.join("; ")}, ${AGAIN}`);
};

const isNoCheckout = ([first, ...rest]: Problems) =>
  rest.length === 0 &&
  first.code === "PACCA_COMPOSE_UNREADABLE" &&
  first.reason.kind === "no-checkout";

const stackCheck = (stack: StackRead) => {
  if (stack.kind === "blocked") {
    return skippedFor("stack", stack.by);
  }

  if (stack.kind === "unreadable") {
    return explained(
      "stack",
      isNoCheckout(stack.problems) ? "skip" : "fail",
      stack.problems
    );
  }

  if (!stack.services.ok) {
    return explained("stack", "fail", stack.services.problems);
  }

  const verdict = verdictOf(stack.services.value);

  if (verdict.kind === "up") {
    return ok("stack", "the compose file reads, and the stack is up");
  }

  if (verdict.kind === "not-running") {
    return ok("stack", "the compose file reads, and the stack is not running");
  }

  return notOk(
    "stack",
    "warn",
    `the compose file reads, but the stack is not up: ${listOf(verdict.reasons)}`,
    `see why with \`pacca logs ${verdict.names.join(" ")}\``
  );
};

const settingsCheck = (
  tolerated: readonly Problem<Tolerable>[],
  configExists: boolean
) => {
  if (tolerated.length === 0) {
    return ok(
      "settings",
      configExists
        ? "every variable and the saved config are valid"
        : "every variable is valid, and nothing is saved"
    );
  }

  return explained("settings", "fail", tolerated);
};

const configCheck = ({ exists, file }: DoctorInput["config"]) =>
  ok(
    "config",
    exists
      ? `the config file is '${file}'`
      : `the config file '${file}' does not exist, so nothing is saved`
  );

interface Fault {
  readonly fix: string;
  readonly status: "fail" | "warn";
  readonly why: string;
}

const nodeRead = ({
  found,
  major,
  version,
}: Awaited<ReturnType<typeof readNodeVersion>>) => {
  if (found === null) {
    return {
      fault: {
        fix: INSTALL_NODE,
        status: "fail",
        why: explain({
          code: "PACCA_NODE_UNUSABLE",
          reason: { kind: "missing" },
        }).why,
      } satisfies Fault,
    };
  }

  if (major === null || version === null) {
    return {
      fault: {
        fix: INSTALL_NODE,
        status: "fail",
        why: `the node on PATH, '${found}', printed no version for \`node --version\``,
      } satisfies Fault,
    };
  }

  return major < OLDEST_NODE
    ? {
        fault: {
          fix: INSTALL_NODE,
          status: "fail",
          why: `the node on PATH, '${found}', is version '${version}', and ${NEEDS_NODE}`,
        } satisfies Fault,
      }
    : { fault: null, text: `node ${version} at '${found}'` };
};

const launcherCheck = async ({
  entry,
  env,
  node,
}: {
  readonly entry: string;
  readonly env: Env;
  readonly node: Awaited<ReturnType<typeof readNodeVersion>>;
}) => {
  const id = "launcher";
  const place = launcherPlace(env);
  const found = await readLauncher(place.file);
  const setupHere = `\`${shellCommand(["node", entry, "setup"])}\``;

  if (found.kind === "absent") {
    return ok(
      id,
      `there is no launcher '${place.file}'; \`pacca setup\` writes it`
    );
  }

  if (found.kind === "foreign") {
    return notOk(
      id,
      "warn",
      `'${place.file}' is not a launcher \`pacca setup\` made, so \`pacca\` runs something else`,
      `move '${place.file}' aside and run ${setupHere}, ${AGAIN}`
    );
  }

  const read = nodeRead(node);

  const faults = [
    ...(read.fault === null ? [] : [read.fault]),
    ...(found.entry === entry
      ? []
      : [
          {
            fix: `run ${setupHere} to point it at this pacca`,
            status: "warn",
            why:
              found.entry === null
                ? "pacca cannot read which entry file it runs"
                : `it runs '${found.entry}', not this pacca's '${entry}'`,
          } satisfies Fault,
        ]),
    ...(place.onPath
      ? []
      : [
          {
            fix: `add '${place.dir}' to PATH`,
            status: "warn",
            why: `'${place.dir}' is not on PATH`,
          } satisfies Fault,
        ]),
  ];

  const named = `the launcher '${place.file}'`;

  if (read.fault === null && faults.length === 0) {
    return ok(
      id,
      `${named} runs this pacca with ${read.text}, and '${place.dir}' is on PATH`
    );
  }

  return notOk(
    id,
    faults.some(({ status }) => status === "fail") ? "fail" : "warn",
    `${named} is pacca's, but ${faults.map(({ why }) => why).join("; ")}`,
    `${faults.map(({ fix }) => fix).join("; ")}, ${AGAIN}`
  );
};

const withoutCheckout = (found: string, repos: readonly string[]) =>
  repos.length === 1
    ? `${found}, but ${listOf(repos)} has no checkout`
    : `${found}, but ${repos.length} repositories have no checkout: ${listOf(repos)}`;

const workspaceCheck = async ({ chosen, cwd }: WorkspaceLookup) => {
  if (chosen?.state !== "workspace") {
    const { fix, why } = explain({
      chosen,
      cwd,
      code: "PACCA_NO_WORKSPACE",
      mayMake: false,
    });

    return notOk("workspace", "fail", why, fix);
  }

  const links = await readLinks(chosen.dir);

  const missing = links.flatMap(({ checkout, repo }) =>
    checkout === null ? [repo] : []
  );

  const found = `'${chosen.dir}', from ${WORKSPACE_SOURCE[chosen.from]}, is a workspace`;

  if (missing.length === 0) {
    return ok("workspace", `${found}, and every repository has a checkout`);
  }

  if (missing.length === links.length) {
    return notOk(
      "workspace",
      "warn",
      `${found}, but no repository has a checkout, so it was never synced`,
      "run `pacca sync`"
    );
  }

  return notOk(
    "workspace",
    "warn",
    withoutCheckout(found, missing),
    `run \`pacca sync ${missing.join(" ")}\``
  );
};

const CLEARS_NEXT = "the next pacca run that takes it clears it";

const lockCheck = (
  workspace: WorkspaceLookup,
  isAlive: (pid: number) => boolean
) => {
  if (workspace.chosen?.state !== "workspace") {
    return skippedFor("lock", "workspace");
  }

  const { lock, state } = readLock(workspace.chosen.dir, isAlive);
  const named = `the workspace lock '${lock}'`;

  if (state.kind === "free") {
    return ok("lock", `${named} is free`);
  }

  if (state.kind === "starting") {
    return ok("lock", `a pacca run is taking ${named}`);
  }

  if (state.kind === "held") {
    return ok("lock", `pid ${state.pid}, which is running, holds ${named}`);
  }

  if (state.kind === "dead") {
    return ok(
      "lock",
      `${named} was left by pid ${state.pid}, which is no longer running, and ${CLEARS_NEXT}`
    );
  }

  if (state.kind === "abandoned") {
    return ok(
      "lock",
      `${named} has no pid and is more than ${STALE_AFTER_MS / 1000} seconds old, and ${CLEARS_NEXT}`
    );
  }

  const { fix, why } = explain({
    lock,
    code: "PACCA_LOCK_UNUSABLE",
    reason: state.kind,
    variant: "doctor",
  });

  return notOk("lock", "fail", why, fix);
};

interface DoctorInput {
  readonly config: { readonly exists: boolean; readonly file: string };
  readonly entry: string;
  readonly env: Env;
  readonly isAlive: (pid: number) => boolean;
  readonly runner: Runner;
  readonly settings: { readonly composeProject: string };
  readonly tolerated: readonly Problem<Tolerable>[];
  readonly workspace: WorkspaceLookup;
}

export const doctor = async ({
  config,
  entry,
  env,
  isAlive,
  runner,
  settings,
  tolerated,
  workspace,
}: DoctorInput) => {
  const git = await gitCheck(runner, workspace.cwd);

  const docker = dockerCheck(
    await readDocker(runner, { cwd: workspace.cwd, variant: "doctor" })
  );

  const keyTools = await findTools(runner, SESSION_KEY_TOOLS);
  const installTools = await findTools(runner, INSTALL_TOOLS);

  const checkouts =
    workspace.chosen?.state === "workspace"
      ? await readNeeds(workspace.chosen.dir)
      : null;

  const node = await readNodeVersion(runner, {
    cwd: workspace.cwd,
    variant: "doctor",
  });

  const stack = await readStack({ docker, runner, settings, workspace });

  const checks = [
    git,
    docker,
    keyToolsCheck(keyTools, stack),
    installToolsCheck(installTools, checkouts, node.major),
    settingsCheck(tolerated, config.exists),
    configCheck(config),
    await launcherCheck({ entry, env, node }),
    await workspaceCheck(workspace),
    lockCheck(workspace, isAlive),
    stackCheck(stack),
  ];

  const [first, ...rest] = checks.flatMap(({ id, status }) =>
    status === "fail" ? [id] : []
  );

  return {
    problems:
      first === undefined
        ? []
        : [{ checks: [first, ...rest], code: "PACCA_DOCTOR_FAILED" } as const],
    value: { checks } satisfies DoctorResult,
  };
};
