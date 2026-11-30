import type { SchemaName, StackService } from "./stack.ts";

/** Which of the files that mean migrations a service's build context holds. */
export interface MigrationFiles {
  readonly alembicIni: boolean;
  readonly migratePy: boolean;
}

export type MigrationCommand = readonly [string, ...string[]];

/** What runs a service's migrations: `migrate.py` wins over `alembic.ini`. */
export const migrationCommand = ({ alembicIni, migratePy }: MigrationFiles) => {
  if (migratePy) {
    return ["python", "migrate.py"] as const satisfies MigrationCommand;
  }

  return alembicIni
    ? (["alembic", "upgrade", "head"] as const satisfies MigrationCommand)
    : null;
};

export interface Migration {
  readonly command: MigrationCommand;
  readonly service: string;
}

export interface DatabasePlan {
  readonly schemas: readonly SchemaName[];
  readonly service: string;
}

/**
 * The migrations to run, in compose order, and each database service they
 * use, in compose order, with the schemas those migrations need.
 */
export const planMigrations = (
  services: readonly StackService[],
  commands: ReadonlyMap<string, MigrationCommand>
) => {
  const migrating = services.filter(({ name }) => commands.has(name));

  const migrations = migrating.flatMap(({ name }) => {
    const command = commands.get(name);

    return command === undefined ? [] : [{ command, service: name }];
  });

  const databases = services.flatMap(({ name }) => {
    const users = migrating.flatMap(({ database }) =>
      database?.service === name ? [database] : []
    );

    if (users.length === 0) {
      return [];
    }

    const schemas = [
      ...new Set(
        users.flatMap(({ schema }) => (schema === null ? [] : [schema]))
      ),
    ];

    return [{ schemas, service: name } satisfies DatabasePlan];
  });

  return { databases, migrations };
};

export const startDatabaseArgs = (service: string) => [
  "up",
  "-d",
  "--wait",
  service,
];

const PSQL =
  'psql -v ON_ERROR_STOP=1 -q -U "$POSTGRES_USER" -d "$POSTGRES_DB" -c "$1"';

export const schemaSql = (schemas: readonly SchemaName[]) =>
  schemas.map((schema) => `CREATE SCHEMA IF NOT EXISTS "${schema}";`).join(" ");

/**
 * The compose arguments that create the schemas in the database container,
 * as its own user and database, so that pacca reads no credential.
 */
export const createSchemasArgs = ({ schemas, service }: DatabasePlan) => [
  "exec",
  "-T",
  service,
  "sh",
  "-c",
  PSQL,
  "sh",
  schemaSql(schemas),
];

export const migrationArgs = ({ command, service }: Migration) => [
  "run",
  "--rm",
  "--no-deps",
  "-T",
  service,
  ...command,
];

const UNKNOWN_REVISION =
  /Can't locate revision identified by '(?<revision>[^']+)'/u;

/** The revision in alembic's unknown-revision line, when a line holds it. */
export const unknownRevisionIn = (lines: readonly string[]) => {
  for (const line of lines) {
    const revision = UNKNOWN_REVISION.exec(line)?.groups?.revision;

    if (revision !== undefined) {
      return revision;
    }
  }

  return null;
};

const SECTION = /^\[(?<name>[^\]]+)\]$/u;

const SCRIPT_LOCATION = /^script_location\s*[:=](?<value>.*)$/iu;

const HERE = /^%\(here\)s\/?/u;

/**
 * The `script_location` an `alembic.ini` gives in its `[alembic]` section,
 * relative to the file's directory, or null when it gives none.
 */
export const scriptLocationOf = (ini: string) => {
  let section: string | null = null;

  for (const raw of ini.split(/\r?\n/u)) {
    const line = raw.trim();
    const header = SECTION.exec(line)?.groups?.name;

    if (header !== undefined) {
      section = header;
    }

    const value =
      section === "alembic"
        ? SCRIPT_LOCATION.exec(line)?.groups?.value?.trim()
        : undefined;

    if (value !== undefined && value !== "") {
      return value.replace(HERE, "") || ".";
    }
  }

  return null;
};

const REVISION = /^revision\s*(?::[^=\n]*)?=\s*["'](?<id>[^"'\n]+)["']/mu;

const DOWN_REVISION = /^down_revision\b(?<rest>[^\n]*)$/mu;

const QUOTED = /["'](?<id>[^"']+)["']/gu;

/**
 * The revision an alembic migration file defines and the revisions it
 * follows, or null for a file that defines none.
 */
export const revisionOf = (text: string) => {
  const id = REVISION.exec(text)?.groups?.id;

  if (id === undefined) {
    return null;
  }

  const rest = DOWN_REVISION.exec(text)?.groups?.rest ?? "";
  const value = rest.includes("=") ? rest.slice(rest.indexOf("=") + 1) : "";

  const downs = [...value.matchAll(QUOTED)].flatMap(({ groups }) =>
    groups?.id === undefined ? [] : [groups.id]
  );

  return { downs, id };
};

/**
 * The newest revision below `revision`, in the migrations that define it, that
 * this checkout also has: the revision to downgrade to before going back.
 */
export const downgradeTarget = (
  revision: string,
  theirs: ReadonlyMap<string, readonly string[]>,
  ours: ReadonlySet<string>
) => {
  const seen = new Set([revision]);
  const queue = [revision];

  for (const id of queue) {
    for (const down of theirs.get(id) ?? []) {
      if (ours.has(down)) {
        return down;
      }

      if (!seen.has(down)) {
        seen.add(down);
        queue.push(down);
      }
    }
  }

  return null;
};
