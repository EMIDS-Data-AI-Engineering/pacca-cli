import {
  existsSync,
  mkdirSync,
  readFileSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vite-plus/test";
import { z } from "zod";

import { dockerCalls } from "../support/calls.ts";
import {
  makeCheckouts,
  makeWorkspaceSandbox,
  pacca,
  problemText,
  toolsBin,
} from "../support/helpers.ts";
import type { Sandbox } from "../support/helpers.ts";
import { REPO_NAMES } from "../support/repos.ts";
import {
  composeFileOf,
  makeMigratingStack,
  makeStack,
  seedInto,
} from "../support/stack.ts";
import { makeRepos } from "../support/workspaces.ts";

const PROJECT = "pacca-control-plane";

const ANY_MS: unknown = expect.any(Number);

const PsEnvelope = z.object({
  result: z.object({
    services: z.array(z.object({ name: z.string(), up: z.boolean() })),
  }),
});

const CONFIG = ["config", "--format", "json", "--no-env-resolution"];

const VARIABLES = [
  "config",
  "--variables",
  "--format",
  "json",
  "--no-env-resolution",
];

const BUILD = ["build", "backend", "synapse_backend"];

const START_DATABASE = ["up", "-d", "--wait", "postgres"];

const SCHEMAS = [
  "exec",
  "-T",
  "postgres",
  "sh",
  "-c",
  'psql -v ON_ERROR_STOP=1 -q -U "$POSTGRES_USER" -d "$POSTGRES_DB" -c "$1"',
  "sh",
  'CREATE SCHEMA IF NOT EXISTS "synapse";',
];

const MIGRATE_BACKEND = [
  "run",
  "--rm",
  "--no-deps",
  "-T",
  "backend",
  "python",
  "migrate.py",
];

const MIGRATE_SYNAPSE = [
  "run",
  "--rm",
  "--no-deps",
  "-T",
  "synapse_backend",
  "alembic",
  "upgrade",
  "head",
];

const ALEMBIC_INFO =
  "INFO  [alembic.runtime.migration] Context impl PostgresqlImpl.";

const header = (index: number, title: string) => `==> [${index}/5] ${title}`;

const PREREQUISITES = [
  header(1, "Checking prerequisites"),
  "✓ docker 29.9.3, docker compose 5.7.1",
];

const COMPOSE_FILE = [
  header(2, "Checking the compose file"),
  "✓ read pacca-control-plane/dev/docker-compose.yml",
];

const ENV_FILES = [
  header(3, "Env files"),
  "✓ made the session key with pacca-control-plane/dev/scripts/local-session-key",
];

const BUILT = [
  header(4, "Building the images"),
  " Image built",
  "✓ built backend and synapse_backend",
];

const MIGRATING_HEADER = header(5, "Migrating the database");

const STARTED = "✓ started postgres, which has the schema synapse";

const AGAIN = "then run `pacca migrate` again";

const lines = (...texts: readonly string[]) =>
  texts.map((text) => `${text}\n`).join("");

const timed = (text: string) =>
  text.replaceAll(/ {2}\d+(?:\.\d)?s$/gmu, "  <time>");

const stackCalls = (sandbox: Sandbox) => {
  const head = ["compose", "-p", PROJECT, "-f", composeFileOf(sandbox)];

  return dockerCalls(sandbox).flatMap(({ args }) =>
    head.every((word, index) => args[index] === word)
      ? [args.slice(head.length)]
      : []
  );
};

const keyFile = (sandbox: Sandbox, name: string) =>
  path.join(path.dirname(composeFileOf(sandbox)), name);

const KEY_FILES = [".env.session-signing", ".env.session-verify"];

describe("pacca migrate", () => {
  it("builds the services that migrate, starts only their database, creates its schemas, then runs each migration in a container of its own, in compose order", () => {
    const sandbox = makeMigratingStack();

    const run = pacca(["migrate"], { sandbox });
    const ps = pacca(["ps", "--json"], { sandbox });
    const { result } = PsEnvelope.parse(JSON.parse(ps.stdout));

    expect({
      calls: stackCalls(sandbox),
      up: result.services.flatMap(({ name, up }) => (up ? [name] : [])),
      run: { ...run, stderr: timed(run.stderr) },
    }).toStrictEqual({
      calls: [
        CONFIG,
        VARIABLES,
        BUILD,
        START_DATABASE,
        SCHEMAS,
        MIGRATE_BACKEND,
        MIGRATE_SYNAPSE,
        CONFIG,
        ["ps", "--all", "--format", "json"],
      ],
      up: ["postgres"],
      run: {
        status: 0,
        stderr: lines(
          ...PREREQUISITES,
          ...COMPOSE_FILE,
          ...ENV_FILES,
          ...BUILT,
          MIGRATING_HEADER,
          STARTED,
          ALEMBIC_INFO,
          "✓ migrated backend with `python migrate.py`  <time>",
          ALEMBIC_INFO,
          "✓ migrated synapse_backend with `alembic upgrade head`  <time>"
        ),
        stdout: "Migrated backend and synapse_backend\n",
      },
    });
  });

  it("names the compose plugin when `docker compose version` fails, and calls nothing else", () => {
    const sandbox = makeMigratingStack();

    const run = pacca(["migrate"], {
      sandbox,
      env: { PACCA_TEST_DOCKER_COMPOSE: "missing" },
    });

    expect({
      calls: stackCalls(sandbox),
      code: /\[(?<code>PACCA_\w+)\] docker has no compose plugin/u.exec(
        run.stderr
      )?.groups?.code,
      status: run.status,
    }).toStrictEqual({ calls: [], code: "PACCA_TOOL_MISSING", status: 1 });
  });

  it("names a docker daemon that does not answer, and calls nothing else", () => {
    const sandbox = makeMigratingStack();

    const run = pacca(["migrate"], {
      sandbox,
      env: { PACCA_TEST_DOCKER_DAEMON: "down" },
    });

    expect({
      calls: stackCalls(sandbox),
      codes: [...run.stderr.matchAll(/^\[(?<code>PACCA_\w+)\]/gmu)].map(
        ({ groups }) => groups?.code
      ),
      status: run.status,
    }).toStrictEqual({
      calls: [],
      codes: ["PACCA_DOCKER_DAEMON_DOWN"],
      status: 1,
    });
  });

  it("leaves the server version out when `docker version` fails, and goes on", () => {
    const sandbox = makeMigratingStack();

    const run = pacca(["migrate"], {
      sandbox,
      env: { PACCA_TEST_DOCKER_FAIL: "version" },
    });

    expect({
      line: run.stderr.split("\n")[1],
      status: run.status,
    }).toStrictEqual({
      line: "✓ docker, docker compose 5.7.1",
      status: 0,
    });
  });

  it("gives each database with its schemas, and each migration with its time, as JSON", () => {
    const sandbox = makeMigratingStack();

    const run = pacca(["--json", "migrate"], { sandbox });
    const envelope: unknown = JSON.parse(run.stdout);

    expect({ envelope, status: run.status }).toStrictEqual({
      envelope: {
        command: "migrate",
        ok: true,
        result: {
          databases: [{ schemas: ["synapse"], service: "postgres" }],
          migrations: [
            {
              command: ["python", "migrate.py"],
              ms: ANY_MS,
              service: "backend",
            },
            {
              command: ["alembic", "upgrade", "head"],
              ms: ANY_MS,
              service: "synapse_backend",
            },
          ],
        },
        schemaVersion: 1,
      },
      status: 0,
    });
  });

  it("says no service has migrations, builds nothing, starts nothing, and succeeds", () => {
    const sandbox = makeStack();

    for (const name of KEY_FILES) {
      writeFileSync(keyFile(sandbox, name), "");
    }

    const run = pacca(["migrate"], { sandbox });

    expect({ run, calls: stackCalls(sandbox) }).toStrictEqual({
      calls: [CONFIG, VARIABLES],
      run: {
        status: 0,
        stderr: lines(
          ...PREREQUISITES,
          ...COMPOSE_FILE,
          header(3, "Env files"),
          "✓ every env file the compose config reads exists",
          header(4, "Building the images"),
          "! no service has migrations, so no image is built",
          MIGRATING_HEADER,
          "! no service has migrations"
        ),
        stdout: "No service has migrations\n",
      },
    });
  });

  it("stops at the first failed migration, so no later one runs", () => {
    const sandbox = makeMigratingStack();

    const run = pacca(["migrate"], {
      sandbox,
      env: { PACCA_TEST_DOCKER_FAIL: "migration" },
    });

    expect({ run, calls: stackCalls(sandbox).slice(-1) }).toStrictEqual({
      calls: [MIGRATE_BACKEND],
      run: {
        status: 1,
        stderr: [
          lines(
            ...PREREQUISITES,
            ...COMPOSE_FILE,
            ...ENV_FILES,
            ...BUILT,
            MIGRATING_HEADER,
            STARTED,
            "INFO  [alembic.runtime.migration] Running upgrade  -> 0002, add a column",
            'sqlalchemy.exc.ProgrammingError: relation "widgets" does not exist'
          ),
          problemText(
            "PACCA_MIGRATION_FAILED",
            'backend: its migration `python migrate.py` exited with status 1: sqlalchemy.exc.ProgrammingError: relation "widgets" does not exist',
            `fix what backend's migration printed above, ${AGAIN}`
          ),
        ].join(""),
        stdout: "",
      },
    });
  });

  it("prints the end of what the failed migration printed under --quiet", () => {
    const sandbox = makeMigratingStack();

    const run = pacca(["--quiet", "migrate"], {
      sandbox,
      env: { PACCA_TEST_DOCKER_FAIL: "migration" },
    });

    expect(run).toStrictEqual({
      status: 1,
      stderr: [
        lines(
          "INFO  [alembic.runtime.migration] Running upgrade  -> 0002, add a column",
          'sqlalchemy.exc.ProgrammingError: relation "widgets" does not exist'
        ),
        problemText(
          "PACCA_MIGRATION_FAILED",
          'backend: its migration `python migrate.py` exited with status 1: sqlalchemy.exc.ProgrammingError: relation "widgets" does not exist',
          `fix what backend's migration printed above, ${AGAIN}`
        ),
      ].join(""),
      stdout: "",
    });
  });

  it("names a database that does not start, and migrates nothing", () => {
    const sandbox = makeMigratingStack();

    const run = pacca(["migrate"], {
      sandbox,
      env: { PACCA_TEST_DOCKER_FAIL: "database" },
    });

    expect({ run, calls: stackCalls(sandbox) }).toStrictEqual({
      calls: [CONFIG, VARIABLES, BUILD, START_DATABASE],
      run: {
        status: 1,
        stderr: [
          lines(
            ...PREREQUISITES,
            ...COMPOSE_FILE,
            ...ENV_FILES,
            ...BUILT,
            MIGRATING_HEADER,
            "container pacca-control-plane-postgres-1 is unhealthy"
          ),
          problemText(
            "PACCA_DATABASE_DID_NOT_START",
            "the database service postgres did not start: `docker compose up -d --wait postgres` exited with status 1: container pacca-control-plane-postgres-1 is unhealthy",
            `see why with \`pacca logs postgres\`, ${AGAIN}`
          ),
        ].join(""),
        stdout: "",
      },
    });
  });

  it("names the schemas psql could not create, and migrates nothing", () => {
    const sandbox = makeMigratingStack();

    const run = pacca(["migrate"], {
      sandbox,
      env: { PACCA_TEST_DOCKER_FAIL: "psql" },
    });

    const refused =
      'psql: error: connection to server on socket "/var/run/postgresql/.s.PGSQL.5432" failed: FATAL:  role "nobody" does not exist';

    expect({
      calls: stackCalls(sandbox).slice(-2),
      status: run.status,
      stderr: run.stderr.slice(run.stderr.indexOf(MIGRATING_HEADER)),
    }).toStrictEqual({
      calls: [START_DATABASE, SCHEMAS],
      status: 1,
      stderr: [
        lines(MIGRATING_HEADER, refused),
        problemText(
          "PACCA_SCHEMAS_FAILED",
          `postgres: creating the schema synapse failed: psql exited with status 2: ${refused}`,
          `fix what psql printed above, ${AGAIN}`
        ),
      ].join(""),
    });
  });

  it("names the image build that failed, and starts nothing", () => {
    const sandbox = makeMigratingStack();

    const run = pacca(["migrate"], {
      sandbox,
      env: { PACCA_TEST_DOCKER_FAIL: "compose-build" },
    });

    expect({
      calls: stackCalls(sandbox),
      status: run.status,
      problem: run.stderr.slice(run.stderr.indexOf("[PACCA_")),
    }).toStrictEqual({
      calls: [CONFIG, VARIABLES, BUILD],
      problem: problemText(
        "PACCA_IMAGE_BUILD_FAILED",
        '`docker compose build backend synapse_backend` exited with status 17: failed to solve: process "/bin/sh -c pip install -r requirements.txt" did not complete successfully: exit code: 1',
        `fix what the build printed above, ${AGAIN}`
      ),
      status: 1,
    });
  });

  it("stops at a compose file docker cannot read, before any image is built", () => {
    const sandbox = makeMigratingStack();

    const run = pacca(["migrate"], {
      sandbox,
      env: { PACCA_TEST_DOCKER_FAIL: "config" },
    });

    expect({
      calls: stackCalls(sandbox),
      code: /\[(?<code>PACCA_\w+)\]/u.exec(run.stderr)?.groups?.code,
      status: run.status,
    }).toStrictEqual({
      calls: [CONFIG],
      code: "PACCA_COMPOSE_UNREADABLE",
      status: 1,
    });
  });

  it("tells a workspace that was never synced how to sync, without calling docker", () => {
    const sandbox = makeWorkspaceSandbox();

    for (const repo of REPO_NAMES) {
      symlinkSync(
        path.join("..", "..", repo, "dev"),
        path.join(sandbox.cwd, ".pacca", "checkouts", repo)
      );
    }

    const run = pacca(["migrate"], { sandbox });

    expect({
      calls: dockerCalls(sandbox),
      code: /\[(?<code>PACCA_\w+)\]/u.exec(run.stderr)?.groups?.code,
      status: run.status,
    }).toStrictEqual({ calls: [], code: "PACCA_NOT_SYNCED", status: 1 });
  });

  it("names a compose variable for a repository not in the table, and builds nothing", () => {
    const sandbox = makeMigratingStack();

    seedInto("pacca-control-plane@extra", path.dirname(composeFileOf(sandbox)));

    const run = pacca(["migrate"], { sandbox });

    expect({
      calls: stackCalls(sandbox),
      status: run.status,
      problem: run.stderr.slice(run.stderr.indexOf("[PACCA_")),
    }).toStrictEqual({
      calls: [CONFIG, VARIABLES],
      problem: problemText(
        "PACCA_UNKNOWN_CHECKOUT_VARIABLE",
        `the compose file '${composeFileOf(sandbox)}' reads PACCA_NOBODY_DIR, which names pacca-nobody, a repository that is not in pacca's table`,
        `add pacca-nobody to pacca's repository table, or take PACCA_NOBODY_DIR out of pacca-control-plane's compose file, ${AGAIN}`
      ),
      status: 1,
    });
  });

  it("says to update pacca-control-plane when its compose file reads no checkout variable and builds outside a linked checkout", () => {
    const sandbox = makeWorkspaceSandbox();
    const plane = path.join(sandbox.cwd, PROJECT);

    makeCheckouts(
      sandbox.cwd,
      REPO_NAMES.filter((repo) => repo !== PROJECT)
    );
    mkdirSync(plane);
    seedInto(PROJECT, plane);
    seedInto("pacca-control-plane@legacy", plane);
    symlinkSync(
      path.join("..", "..", PROJECT),
      path.join(sandbox.cwd, ".pacca", "checkouts", PROJECT)
    );

    const run = pacca(["migrate"], { sandbox });
    const api = path.join(sandbox.cwd, "pacca-cortex-api");

    const update =
      "update pacca-control-plane, whose compose file reads no checkout variable, so it is older than them: run `pacca sync pacca-control-plane`";

    expect({
      status: run.status,
      problem: run.stderr.slice(
        run.stderr.indexOf("[PACCA_"),
        run.stderr.indexOf("╰▶")
      ),
      built: dockerCalls(sandbox).some(({ args }) => args.includes("build")),
    }).toStrictEqual({
      built: false,
      problem: [
        `[PACCA_COMPOSE_PATH_WRONG] backend's build context '${api}' is in pacca-cortex-api's directory, but not in the checkout its link leads to, '${api}/dev'`,
        `├▶ fix: ${update}, ${AGAIN}`,
        "",
      ].join("\n"),
      status: 1,
    });
  });

  it("gives the session key script pacca-infrastructure's checkout from its link, not from the shell", () => {
    const sandbox = makeMigratingStack();

    const run = pacca(["migrate"], {
      sandbox,
      env: { PACCA_INFRASTRUCTURE_DIR: "/nowhere" },
    });

    expect({
      keys: KEY_FILES.map((name) => existsSync(keyFile(sandbox, name))),
      status: run.status,
    }).toStrictEqual({ keys: [true, true], status: 0 });
  });

  it("runs the session key script when only one key file exists, and its refusal is the error", () => {
    const sandbox = makeMigratingStack();

    const script = path.join(
      path.dirname(composeFileOf(sandbox)),
      "scripts",
      "local-session-key"
    );

    writeFileSync(keyFile(sandbox, ".env.session-signing"), "");

    const run = pacca(["migrate"], { sandbox });

    const refusal =
      "local-session-key: .env.session-signing already exists; remove both files to make a new key";

    expect({
      calls: stackCalls(sandbox),
      status: run.status,
      stderr: run.stderr.slice(run.stderr.indexOf(header(3, "Env files"))),
    }).toStrictEqual({
      calls: [CONFIG, VARIABLES],
      status: 1,
      stderr: [
        lines(header(3, "Env files"), refusal),
        problemText(
          "PACCA_SESSION_KEY_FAILED",
          `the session key script '${script}' exited with status 1: ${refusal}`,
          `fix what the script printed above. When only one of the two key files exists, the script refuses: remove it, and the script makes both, ${AGAIN}`
        ),
      ].join(""),
    });
  });

  it("stops at the env-file step when the session key is missing and python3 is not on PATH, naming python3 and the session key", () => {
    const sandbox = makeMigratingStack();

    const run = pacca(["migrate"], {
      sandbox,
      env: { PATH: toolsBin(sandbox, ["python3"]) },
    });

    expect({
      calls: stackCalls(sandbox),
      status: run.status,
      stderr: run.stderr.slice(run.stderr.indexOf(header(3, "Env files"))),
    }).toStrictEqual({
      calls: [CONFIG, VARIABLES],
      status: 1,
      stderr: [
        lines(header(3, "Env files")),
        problemText(
          "PACCA_TOOL_MISSING",
          "python3 is not on PATH, and `pacca migrate` needs it to make the session key",
          `install python3, ${AGAIN}`
        ),
      ].join(""),
    });
  });

  it("runs no session key script for a compose file that reads no key file", () => {
    const sandbox = makeMigratingStack();
    const file = composeFileOf(sandbox);

    writeFileSync(
      file,
      readFileSync(file, "utf-8").replaceAll(
        /^ {4}env_file:\n {6}- path: \.env\.session-\w+\n {8}required: false\n/gmu,
        ""
      )
    );

    const run = pacca(["migrate"], {
      sandbox,
      env: { PATH: toolsBin(sandbox, ["openssl", "python3"]) },
    });

    expect({
      keys: KEY_FILES.map((name) => existsSync(keyFile(sandbox, name))),
      status: run.status,
      step: run.stderr.slice(
        run.stderr.indexOf(header(3, "Env files")),
        run.stderr.indexOf(header(4, "Building the images"))
      ),
    }).toStrictEqual({
      keys: [false, false],
      status: 0,
      step: lines(
        header(3, "Env files"),
        "✓ every env file the compose config reads exists"
      ),
    });
  });

  it("needs neither openssl nor python3 when both key files exist", () => {
    const sandbox = makeMigratingStack();

    for (const name of KEY_FILES) {
      writeFileSync(keyFile(sandbox, name), "");
    }

    const run = pacca(["migrate"], {
      sandbox,
      env: { PATH: toolsBin(sandbox, ["openssl", "python3"]) },
    });

    expect(run.status).toBe(0);
  });

  it("notes an env file nothing makes, with the services that read it, and goes on", () => {
    const sandbox = makeMigratingStack();

    const run = pacca(["migrate"], {
      sandbox,
      env: {
        PACCA_TEST_DOCKER_ENV_FILES: "frontend=.env.local mail=.env.local",
      },
    });

    expect({
      status: run.status,
      step: run.stderr.slice(
        run.stderr.indexOf(header(3, "Env files")),
        run.stderr.indexOf(header(4, "Building the images"))
      ),
    }).toStrictEqual({
      status: 0,
      step: lines(
        ...ENV_FILES,
        "! pacca-control-plane/dev/.env.local does not exist, and frontend and mail read it. pacca does not make it"
      ),
    });
  });
});

const makeAheadStack = () => {
  const sandbox = makeStack(
    REPO_NAMES.filter((repo) => repo !== "pacca-synapse-api")
  );

  seedInto(
    "pacca-cortex-api",
    path.join(sandbox.cwd, "pacca-cortex-api", "dev")
  );

  const dir = makeRepos(sandbox).bare("pacca-synapse-api", ["dev", "local"]);

  symlinkSync(
    path.join("..", "..", "pacca-synapse-api", "dev"),
    path.join(sandbox.cwd, ".pacca", "checkouts", "pacca-synapse-api")
  );

  writeFileSync(
    path.join(dir, "local", "alembic", "versions", "0002_more.py"),
    'revision = "0002"\ndown_revision = "0001"\n'
  );

  return { dir, sandbox };
};

describe("pacca migrate, when the database holds a migration this checkout lacks", () => {
  it("names the service, the revision, and the worktree that defines it, and gives both ways out", () => {
    const { dir, sandbox } = makeAheadStack();

    const run = pacca(["migrate"], {
      sandbox,
      env: { PACCA_TEST_DOCKER_UNKNOWN_REVISION: "synapse_backend=0002" },
    });

    expect({
      calls: stackCalls(sandbox).slice(-2),
      status: run.status,
      problem: run.stderr.slice(run.stderr.indexOf("[PACCA_")),
    }).toStrictEqual({
      calls: [MIGRATE_BACKEND, MIGRATE_SYNAPSE],
      problem: problemText(
        "PACCA_DATABASE_AHEAD",
        `synapse_backend: the database holds the migration '0002', which this checkout of pacca-synapse-api does not have, so it came from another branch. The worktree '${path.join(dir, "local")}', on 'local', defines it`,
        "do one of two things. Either link pacca-synapse-api to that worktree with `pacca link pacca-synapse-api local`, run `pacca compose run --rm --no-deps synapse_backend alembic downgrade 0001` there, then run `pacca link pacca-synapse-api dev` and `pacca migrate` again. Or reset the database with `pacca down` and `docker volume rm pacca-control-plane_postgres_data`, which deletes every service's data in it, then run `pacca migrate` and seed it again"
      ),
      status: 1,
    });
  });

  it("still gives both ways out when git cannot read the checkout", () => {
    const sandbox = makeMigratingStack();

    const run = pacca(["migrate"], {
      sandbox,
      env: { PACCA_TEST_DOCKER_UNKNOWN_REVISION: "backend=0002" },
    });

    expect({
      status: run.status,
      problem: run.stderr.slice(run.stderr.indexOf("[PACCA_")),
    }).toStrictEqual({
      problem: problemText(
        "PACCA_DATABASE_AHEAD",
        "backend: the database holds the migration '0002', which this checkout of pacca-cortex-api does not have, so it came from another branch",
        "do one of two things. Either link pacca-cortex-api to the branch that added it with `pacca link pacca-cortex-api <branch>`, run `pacca compose run --rm --no-deps backend alembic downgrade <revision>` with a revision this checkout also has there, then link pacca-cortex-api back and `pacca migrate` again. Or reset the database with `pacca down` and `docker volume rm pacca-control-plane_postgres_data`, which deletes every service's data in it, then run `pacca migrate` and seed it again"
      ),
      status: 1,
    });
  });

  it("still gives both ways out without git on PATH", () => {
    const { sandbox } = makeAheadStack();

    const run = pacca(["migrate"], {
      sandbox,
      env: {
        PACCA_TEST_DOCKER_UNKNOWN_REVISION: "synapse_backend=0002",
        PATH: toolsBin(sandbox, ["git"]),
      },
    });

    expect({
      status: run.status,
      problem: run.stderr.slice(run.stderr.indexOf("[PACCA_")),
    }).toStrictEqual({
      problem: problemText(
        "PACCA_DATABASE_AHEAD",
        "synapse_backend: the database holds the migration '0002', which this checkout of pacca-synapse-api does not have, so it came from another branch",
        "do one of two things. Either link pacca-synapse-api to the branch that added it with `pacca link pacca-synapse-api <branch>`, run `pacca compose run --rm --no-deps synapse_backend alembic downgrade <revision>` with a revision this checkout also has there, then link pacca-synapse-api back and `pacca migrate` again. Or reset the database with `pacca down` and `docker volume rm pacca-control-plane_postgres_data`, which deletes every service's data in it, then run `pacca migrate` and seed it again"
      ),
      status: 1,
    });
  });
});
