import { openStack } from "../adapters/compose.ts";
import type { ComposeStack } from "../adapters/compose.ts";
import { createGit } from "../adapters/git.ts";
import { migrationIn, revisionsIn } from "../adapters/migration-files.ts";
import type { Runner } from "../adapters/run.ts";
import type { Variant } from "../domain/commands.ts";
import { durationOf, listOf, shellCommand } from "../domain/format.ts";
import { doneLine, noteLine, stepHeader } from "../domain/lines.ts";
import {
  createSchemasArgs,
  downgradeTarget,
  migrationArgs,
  planMigrations,
  startDatabaseArgs,
  unknownRevisionIn,
} from "../domain/migrations.ts";
import type { DatabasePlan, Migration } from "../domain/migrations.ts";
import { PaccaError } from "../domain/problems.ts";
import type { DefinedIn, Problem } from "../domain/problems.ts";
import type { RepoName } from "../domain/repos.ts";
import type { MigrateResult } from "../domain/results.ts";
import { builtFrom } from "../domain/stack.ts";
import type { Stack } from "../domain/stack.ts";
import type { Styles } from "../domain/styles.ts";
import { workspaceDir } from "../domain/workspace.ts";
import type { WorkspaceLookup } from "../domain/workspace.ts";
import { requireCheckouts } from "./checkouts.ts";
import { checkComposeFile } from "./compose-check.ts";
import { prepareEnvFiles } from "./env-files.ts";
import { checkPrerequisites } from "./prerequisites.ts";

type Say = (line: (styles: Styles) => string) => void;

const VARIANT = "migrate";

const STEPS = [
  "Checking prerequisites",
  "Checking the compose file",
  "Env files",
  "Building the images",
  "Migrating the database",
] as const;

/**
 * What runs each service's migrations, in compose order, and the database
 * services they use. A service migrates only when it builds from a directory.
 */
export const planOf = async (config: Stack) => {
  const found = await Promise.all(
    config.services.map(async ({ context, name }) => ({
      name,
      command:
        context?.startsWith("/") === true ? await migrationIn(context) : null,
    }))
  );

  return planMigrations(
    config.services,
    new Map(
      found.flatMap(({ command, name }) =>
        command === null ? [] : [[name, command] as const]
      )
    )
  );
};

/**
 * Builds the images of the services named, or of every service when none is
 * named, and stops the run when the build fails.
 */
export const composeBuild = async (
  {
    runner,
    stack,
    variant,
  }: {
    readonly runner: Runner;
    readonly stack: ComposeStack;
    readonly variant: Variant;
  },
  services: readonly string[]
) => {
  const args = ["build", ...services];
  const ran = await stack.step(args);

  if (ran.code !== 0) {
    runner.showTail(ran.tail);

    throw new PaccaError([
      {
        variant,
        args: ["docker", "compose", ...args],
        code: "PACCA_IMAGE_BUILD_FAILED",
        exit: ran.code,
        signal: ran.signal,
        tail: ran.tail,
      },
    ]);
  }
};

const buildImages = async ({
  migrations,
  say,
  ...input
}: {
  readonly migrations: readonly Migration[];
  readonly runner: Runner;
  readonly say: Say;
  readonly stack: ComposeStack;
  readonly variant: Variant;
}) => {
  const services = migrations.map(({ service }) => service);

  if (services.length === 0) {
    say((styles) =>
      noteLine("no service has migrations, so no image is built", styles)
    );

    return;
  }

  await composeBuild(input, services);
  say((styles) => doneLine(`built ${listOf(services)}`, styles));
};

interface MigrateInput {
  readonly config: Stack;
  readonly runner: Runner;
  readonly say: Say;
  readonly stack: ComposeStack;
  readonly variant: Variant;
}

const startDatabase = async (
  { runner, say, stack, variant }: MigrateInput,
  { schemas, service }: DatabasePlan
) => {
  const started = await stack.step(startDatabaseArgs(service));

  if (started.code !== 0) {
    runner.showTail(started.tail);

    throw new PaccaError([
      {
        service,
        variant,
        code: "PACCA_DATABASE_DID_NOT_START",
        exit: started.code,
        signal: started.signal,
        tail: started.tail,
      },
    ]);
  }

  if (schemas.length === 0) {
    say((styles) => doneLine(`started ${service}`, styles));

    return;
  }

  const created = await stack.step(createSchemasArgs({ schemas, service }));

  if (created.code !== 0) {
    runner.showTail(created.tail);

    throw new PaccaError([
      {
        schemas,
        service,
        variant,
        code: "PACCA_SCHEMAS_FAILED",
        exit: created.code,
        signal: created.signal,
        tail: created.tail,
      },
    ]);
  }

  say((styles) =>
    doneLine(
      `started ${service}, which has the ${schemas.length === 1 ? "schema" : "schemas"} ${listOf(schemas)}`,
      styles
    )
  );
};

const NOT_FOUND = { current: null, defined: null } as const;

const findRevision = async (
  runner: Runner,
  {
    checkout,
    repo,
    revision,
  }: {
    readonly checkout: string;
    readonly repo: RepoName;
    readonly revision: string;
  }
) => {
  if ((await runner.find("git")) === null) {
    return NOT_FOUND;
  }

  const git = createGit(runner, { cwd: checkout, variant: VARIANT });

  const { branch: current } = await git.checkoutOf(repo, checkout);
  const listed = await git.worktreesOf(repo, checkout);
  const ours = await revisionsIn(checkout);

  const found = await Promise.all(
    listed
      .flatMap((worktree) =>
        worktree.kind === "checkout" && worktree.branch !== null
          ? [{ branch: worktree.branch, dir: worktree.path }]
          : []
      )
      .map(async (worktree) => ({
        ...worktree,
        theirs: await revisionsIn(worktree.dir),
      }))
  );

  const defining = found.find(({ theirs }) => theirs?.has(revision) === true);

  const defined =
    defining?.theirs === undefined || defining.theirs === null
      ? null
      : ({
          branch: defining.branch,
          dir: defining.dir,
          target: downgradeTarget(
            revision,
            defining.theirs,
            new Set(ours?.keys())
          ),
        } satisfies DefinedIn);

  return { current, defined };
};

const searchRevision = async (
  runner: Runner,
  where: Parameters<typeof findRevision>[1]
) => {
  try {
    return await findRevision(runner, where);
  } catch (error) {
    if (error instanceof PaccaError) {
      return NOT_FOUND;
    }

    throw error;
  }
};

const aheadProblem = async (
  { config, runner, stack, variant }: MigrateInput,
  { revision, service }: { readonly revision: string; readonly service: string }
) => {
  const migrating = config.services.find(({ name }) => name === service);

  const checkout = migrating?.context ?? null;

  const repo =
    migrating === undefined ? null : builtFrom(migrating, stack.checkouts);

  const used = migrating?.database?.service ?? null;
  const database = config.services.find(({ name }) => name === used);

  const search =
    repo === null || checkout === null
      ? NOT_FOUND
      : await searchRevision(runner, { checkout, repo, revision });

  return {
    ...search,
    repo,
    revision,
    service,
    variant,
    code: "PACCA_DATABASE_AHEAD",
    database:
      database === undefined
        ? null
        : {
            service: database.name,
            volumes: database.volumes.map(
              (volume) => config.volumes.get(volume) ?? volume
            ),
          },
  } satisfies Problem;
};

const runMigration = async (input: MigrateInput, migration: Migration) => {
  const started = performance.now();
  const ran = await input.stack.step(migrationArgs(migration));
  const ms = Math.round(performance.now() - started);

  if (ran.code === 0) {
    return ms;
  }

  input.runner.showTail(ran.tail);

  const revision = unknownRevisionIn(ran.tail);

  throw new PaccaError([
    revision === null
      ? {
          command: migration.command,
          code: "PACCA_MIGRATION_FAILED",
          exit: ran.code,
          service: migration.service,
          signal: ran.signal,
          tail: ran.tail,
          variant: input.variant,
        }
      : await aheadProblem(input, { revision, service: migration.service }),
  ]);
};

/**
 * Starts each database the migrations use, creates their schemas, then runs
 * each migration in compose order. The first failure stops the run, so that
 * nothing runs on a schema that is behind.
 */
export const migrateDatabases = async (
  input: MigrateInput & {
    readonly plan: ReturnType<typeof planMigrations>;
  }
) => {
  const { databases, migrations } = input.plan;

  if (migrations.length === 0) {
    input.say((styles) => noteLine("no service has migrations", styles));

    return { databases, migrations: [] } satisfies MigrateResult;
  }

  for (const database of databases) {
    // oxlint-disable-next-line no-await-in-loop -- the first database that does not start stops the run, so none after it starts
    await startDatabase(input, database);
  }

  const done: MigrateResult["migrations"][number][] = [];

  for (const migration of migrations) {
    // oxlint-disable-next-line no-await-in-loop -- migrations run in compose order, and the first failure stops the run
    const ms = await runMigration(input, migration);

    done.push({ ...migration, ms });

    input.say((styles) =>
      doneLine(
        `migrated ${migration.service} with \`${shellCommand(migration.command)}\`  ${durationOf(ms)}`,
        styles
      )
    );
  }

  return { databases, migrations: done } satisfies MigrateResult;
};

interface MigrateCommandInput {
  readonly runner: Runner;
  readonly say: Say;
  readonly settings: { readonly composeProject: string };
  readonly workspace: WorkspaceLookup;
}

/**
 * Brings every service's database schema up to date, starting nothing but
 * the databases.
 */
export const migrate = async ({
  runner,
  say,
  settings,
  workspace,
}: MigrateCommandInput) => {
  const dir = workspaceDir(workspace);
  const { cwd } = workspace;

  const step = (title: (typeof STEPS)[number]) => {
    say((styles) =>
      stepHeader(
        { title, count: STEPS.length, index: STEPS.indexOf(title) + 1 },
        styles
      )
    );
  };

  await requireCheckouts(dir, VARIANT);

  step("Checking prerequisites");
  await checkPrerequisites({
    runner,
    say,
    cwd: dir,
    tools: ["docker"],
    variant: VARIANT,
  });

  step("Checking the compose file");

  const stack = await openStack({
    runner,
    project: settings.composeProject,
    variant: VARIANT,
    workspace: dir,
  });

  const config = await checkComposeFile({
    cwd,
    say,
    stack,
    variant: VARIANT,
  });

  step("Env files");
  await prepareEnvFiles({ config, cwd, runner, say, stack, variant: VARIANT });

  const plan = await planOf(config);

  step("Building the images");
  await buildImages({
    runner,
    say,
    stack,
    migrations: plan.migrations,
    variant: VARIANT,
  });

  step("Migrating the database");

  const value = await migrateDatabases({
    config,
    plan,
    runner,
    say,
    stack,
    variant: VARIANT,
  });

  return { value, problems: [] };
};
