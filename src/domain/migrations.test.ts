import { describe, expect, it } from "vite-plus/test";

import {
  createSchemasArgs,
  downgradeTarget,
  migrationArgs,
  migrationCommand,
  planMigrations,
  revisionOf,
  schemaSql,
  scriptLocationOf,
  unknownRevisionIn,
} from "./migrations.ts";
import type { MigrationCommand } from "./migrations.ts";
import { SchemaNameSchema } from "./stack.ts";
import type { StackService } from "./stack.ts";

const schema = (name: string) => SchemaNameSchema.parse(name);

const service = (name: string, database: StackService["database"] = null) =>
  ({
    database,
    name,
    command: null,
    context: null,
    envFiles: [],
    mounts: [],
    ports: [],
    volumes: [],
  }) satisfies StackService;

const MIGRATE_PY: MigrationCommand = ["python", "migrate.py"];

const UPGRADE: MigrationCommand = ["alembic", "upgrade", "head"];

describe(migrationCommand, () => {
  it.each([
    { alembicIni: false, expected: null, migratePy: false },
    { alembicIni: true, expected: UPGRADE, migratePy: false },
    { alembicIni: false, expected: MIGRATE_PY, migratePy: true },
    { alembicIni: true, expected: MIGRATE_PY, migratePy: true },
  ])(
    "runs $expected for migrate.py $migratePy and alembic.ini $alembicIni",
    ({ alembicIni, expected, migratePy }) => {
      expect(migrationCommand({ alembicIni, migratePy })).toStrictEqual(
        expected
      );
    }
  );
});

describe(planMigrations, () => {
  it("runs the migrations in compose order, and uses each database in compose order with its schemas, once each", () => {
    const services = [
      service("aux_db"),
      service("backend", { schema: null, service: "postgres" }),
      service("code", { schema: schema("code"), service: "postgres" }),
      service("mail"),
      service("notes", { schema: schema("notes"), service: "aux_db" }),
      service("postgres"),
      service("work", { schema: schema("code"), service: "postgres" }),
    ];

    expect(
      planMigrations(
        services,
        new Map([
          ["work", UPGRADE],
          ["backend", MIGRATE_PY],
          ["code", UPGRADE],
          ["notes", UPGRADE],
        ])
      )
    ).toStrictEqual({
      databases: [
        { schemas: ["notes"], service: "aux_db" },
        { schemas: ["code"], service: "postgres" },
      ],
      migrations: [
        { command: MIGRATE_PY, service: "backend" },
        { command: UPGRADE, service: "code" },
        { command: UPGRADE, service: "notes" },
        { command: UPGRADE, service: "work" },
      ],
    });
  });

  it("uses no database that only services without migrations name", () => {
    expect(
      planMigrations(
        [
          service("backend", { schema: null, service: "postgres" }),
          service("code", { schema: schema("code"), service: "postgres" }),
          service("postgres"),
        ],
        new Map([["backend", MIGRATE_PY]])
      )
    ).toStrictEqual({
      databases: [{ schemas: [], service: "postgres" }],
      migrations: [{ command: MIGRATE_PY, service: "backend" }],
    });
  });
});

describe(createSchemasArgs, () => {
  it("creates every schema with one psql call as the container's own user and database", () => {
    expect(
      createSchemasArgs({
        schemas: [schema("code"), schema("work_items")],
        service: "postgres",
      })
    ).toStrictEqual([
      "exec",
      "-T",
      "postgres",
      "sh",
      "-c",
      'psql -v ON_ERROR_STOP=1 -q -U "$POSTGRES_USER" -d "$POSTGRES_DB" -c "$1"',
      "sh",
      'CREATE SCHEMA IF NOT EXISTS "code"; CREATE SCHEMA IF NOT EXISTS "work_items";',
    ]);
  });

  it("writes one statement per schema", () => {
    expect(schemaSql([schema("synapse")])).toBe(
      'CREATE SCHEMA IF NOT EXISTS "synapse";'
    );
  });
});

describe(migrationArgs, () => {
  it("runs the command in a container of its own that starts nothing else", () => {
    expect(migrationArgs({ command: UPGRADE, service: "code" })).toStrictEqual([
      "run",
      "--rm",
      "--no-deps",
      "-T",
      "code",
      "alembic",
      "upgrade",
      "head",
    ]);
  });
});

describe(unknownRevisionIn, () => {
  it("reads the revision from alembic's line, wherever it is in the tail", () => {
    expect(
      unknownRevisionIn([
        "INFO  [alembic.runtime.migration] Context impl PostgresqlImpl.",
        "ERROR [alembic.util.messaging] Can't locate revision identified by 'f6c3d9a2b8e4'",
        "  FAILED: Can't locate revision identified by 'f6c3d9a2b8e4'",
      ])
    ).toBe("f6c3d9a2b8e4");
  });

  it("gives null for any other failure", () => {
    expect(
      unknownRevisionIn([
        'sqlalchemy.exc.ProgrammingError: relation "widgets" does not exist',
      ])
    ).toBeNull();
  });
});

describe(scriptLocationOf, () => {
  it.each([
    { expected: "alembic", ini: "[alembic]\nscript_location = alembic\n" },
    {
      expected: "migrations",
      ini: "[loggers]\nscript_location = elsewhere\n\n[alembic]\nsqlalchemy.url =\nscript_location: migrations\n",
    },
    {
      expected: "db/alembic",
      ini: "[alembic]\nscript_location = %(here)s/db/alembic\r\n",
    },
    { expected: ".", ini: "[alembic]\nscript_location = %(here)s\n" },
    { expected: null, ini: "[alembic]\nsqlalchemy.url = sqlite://\n" },
    { expected: null, ini: "[alembic]\nscript_location =\n" },
  ])("reads $expected", ({ expected, ini }) => {
    expect(scriptLocationOf(ini)).toBe(expected);
  });
});

describe(revisionOf, () => {
  it.each([
    {
      expected: { downs: ["f6c3d9a2b8e4"], id: "112f27be4656" },
      text: 'revision: str = "112f27be4656"\ndown_revision: Union[str, None] = "f6c3d9a2b8e4"\n',
      what: "annotated assignments",
    },
    {
      expected: { downs: ["0005"], id: "0006" },
      text: "revision = '0006'\ndown_revision = '0005'\n",
      what: "plain assignments",
    },
    {
      expected: { downs: [], id: "0001" },
      text: 'revision = "0001"\ndown_revision = None\n',
      what: "the first revision",
    },
    {
      expected: { downs: ["a1", "b2"], id: "c3" },
      text: 'revision = "c3"\ndown_revision = ("a1", "b2")\n',
      what: "a merge",
    },
    {
      expected: null,
      text: '"""Revises: 0001"""\nimport sqlalchemy\n',
      what: "a file that defines no revision",
    },
  ])("reads $what", ({ expected, text }) => {
    expect(revisionOf(text)).toStrictEqual(expected);
  });
});

describe(downgradeTarget, () => {
  const theirs = new Map<string, readonly string[]>([
    ["d4", ["c3"]],
    ["c3", ["b2", "x9"]],
    ["b2", ["a1"]],
    ["x9", ["a1"]],
    ["a1", []],
  ]);

  it("gives the nearest revision below that this checkout also has", () => {
    expect(downgradeTarget("d4", theirs, new Set(["a1", "b2"]))).toBe("b2");
  });

  it("gives null when this checkout shares no revision below it", () => {
    expect(downgradeTarget("d4", theirs, new Set(["z0"]))).toBeNull();
  });
});
