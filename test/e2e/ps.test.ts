import { once } from "node:events";
import { mkdirSync, realpathSync, symlinkSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import path from "node:path";

import { describe, expect, it, onTestFinished } from "vite-plus/test";
import * as z from "zod";

import { dockerCalls } from "../support/calls.ts";
import {
  binWith,
  makeCheckouts,
  makeWorkspaceSandbox,
  pacca,
  paccaInBackground,
  problemText,
} from "../support/helpers.ts";
import type { Sandbox } from "../support/helpers.ts";
import { composeFileOf, makeStack, startStack } from "../support/stack.ts";

const AddressSchema = z.object({ port: z.number().int() });

const EnvelopeSchema = z.object({
  result: z.object({
    pages: z.array(z.object({ service: z.string() })),
    services: z.array(
      z.object({
        exitCode: z.number().nullable(),
        health: z.string().nullable(),
        name: z.string(),
        repo: z.string().nullable(),
        state: z.string(),
        up: z.boolean(),
      })
    ),
  }),
});

const PAGE_SERVICES = [
  "frontend",
  "synapse",
  "backend",
  "synapse_backend",
  "mail",
] as const;

type PageService = (typeof PAGE_SERVICES)[number];

const listen = async () => {
  const server = createServer((_request, response) => {
    response.writeHead(404);
    response.end();
  });

  server.listen(0, "127.0.0.1");
  await once(server, "listening");

  const { port } = AddressSchema.parse(server.address());

  return { port, server };
};

const servePages = async () => {
  const listening = await Promise.all(
    PAGE_SERVICES.map(async () => await listen())
  );

  onTestFinished(() => {
    for (const { server } of listening) {
      server.closeAllConnections();
      server.close();
    }
  });

  return new Map(
    PAGE_SERVICES.map((service, index) => [
      service,
      listening[index]?.port ?? 0,
    ])
  );
};

const silentPort = async () => {
  const { port, server } = await listen();

  server.close();
  await once(server, "close");

  return port;
};

const portsVariable = (ports: ReadonlyMap<string, number>) =>
  [...ports].map(([service, port]) => `${service}=${port}`).join(" ");

const urlOf = (ports: ReadonlyMap<string, number>, service: PageService) =>
  `http://localhost:${ports.get(service) ?? 0}`;

const tableLine = (
  cells: readonly [string, string, string, string],
  stateWidth = "running".length
) => {
  const [name, state, health, url] = cells;

  return [name.padEnd(15), state.padEnd(stateWidth), health.padEnd(7), url]
    .join("  ")
    .trimEnd();
};

const service = (
  name: string,
  repo: string | null,
  more: Partial<{
    exitCode: number | null;
    health: string | null;
    state: string;
    up: boolean;
  }> = {}
) => ({
  name,
  repo,
  exitCode: 0,
  health: null,
  state: "running",
  up: true,
  ...more,
});

const SERVICES_UP = [
  service("backend", "pacca-cortex-api"),
  service("frontend", "pacca-cortex-ui"),
  service("mail", null),
  service("postgres", null, { health: "healthy" }),
  service("synapse", null),
  service("synapse_backend", "pacca-synapse-api"),
];

const RESTARTING = "restarting".length;

const ABSENT = { exitCode: null, health: null, state: "absent", up: false };

const plane = ({ cwd }: Sandbox) =>
  path.join(cwd, "pacca-control-plane", "dev");

describe("pacca ps", () => {
  it("reports up: true on a running stack, and every page answers", async () => {
    const sandbox = makeStack();
    const ports = await servePages();
    const env = { PACCA_TEST_DOCKER_PORTS: portsVariable(ports) };

    startStack(sandbox, env);

    const { status, stderr, stdout } = await paccaInBackground(
      ["--json", "ps"],
      { env, sandbox }
    );

    const envelope: unknown = JSON.parse(stdout);

    expect({ envelope, status, stderr }).toStrictEqual({
      envelope: {
        command: "ps",
        ok: true,
        schemaVersion: 1,
        result: {
          pages: (
            [
              ["Cortex UI", "frontend"],
              ["Synapse UI", "synapse"],
              ["Cortex API", "backend"],
              ["Synapse API", "synapse_backend"],
              ["Mail (dev)", "mail"],
            ] as const
          ).map(([label, name]) => ({
            label,
            answers: true,
            service: name,
            url: urlOf(ports, name),
          })),
          services: SERVICES_UP,
          up: true,
        },
      },
      status: 0,
      stderr: "",
    });
  });

  it("shows a table of service, state, health, and URL, then says the stack is up", async () => {
    const sandbox = makeStack();
    const ports = await servePages();
    const env = { PACCA_TEST_DOCKER_PORTS: portsVariable(ports) };

    startStack(sandbox, env);

    await expect(
      paccaInBackground(["ps"], { env, sandbox })
    ).resolves.toStrictEqual({
      status: 0,
      stderr: "",
      stdout: [
        tableLine(["backend", "running", "", urlOf(ports, "backend")]),
        tableLine(["frontend", "running", "", urlOf(ports, "frontend")]),
        tableLine(["mail", "running", "", urlOf(ports, "mail")]),
        tableLine(["postgres", "running", "healthy", ""]),
        tableLine(["synapse", "running", "", urlOf(ports, "synapse")]),
        tableLine([
          "synapse_backend",
          "running",
          "",
          urlOf(ports, "synapse_backend"),
        ]),
        "",
        "Stack is up.",
        "",
      ].join("\n"),
    });
  });

  it("marks a page that does not answer, and the stack stays up", async () => {
    const sandbox = makeStack();
    const port = await silentPort();
    const env = { PACCA_TEST_DOCKER_PORTS: `frontend=${port}` };

    startStack(sandbox, env);

    const human = await paccaInBackground(["ps"], { env, sandbox });
    const json = await paccaInBackground(["--json", "ps"], { env, sandbox });
    const envelope: unknown = JSON.parse(json.stdout);

    expect({
      envelope,
      line: human.stdout.split("\n")[1],
      status: [human.status, json.status],
    }).toStrictEqual({
      envelope: {
        command: "ps",
        ok: true,
        schemaVersion: 1,
        result: {
          pages: [
            {
              answers: false,
              label: "Cortex UI",
              service: "frontend",
              url: `http://localhost:${port}`,
            },
          ],
          services: SERVICES_UP,
          up: true,
        },
      },
      line: tableLine([
        "frontend",
        "running",
        "",
        `http://localhost:${port} (no answer)`,
      ]),
      status: [0, 0],
    });
  });

  it("reports up: false with the reason when a service keeps restarting, and exits 0", () => {
    const sandbox = makeStack();

    startStack(sandbox, { PACCA_TEST_DOCKER_FAIL: "up" });

    const human = pacca(["ps"], { sandbox });
    const json = pacca(["--json", "ps"], { sandbox });
    const envelope: unknown = JSON.parse(json.stdout);

    expect({ envelope, human }).toStrictEqual({
      envelope: {
        command: "ps",
        ok: true,
        schemaVersion: 1,
        result: {
          pages: [],
          services: [
            service("backend", "pacca-cortex-api", {
              exitCode: 1,
              state: "restarting",
              up: false,
            }),
            ...SERVICES_UP.slice(1),
          ],
          up: false,
        },
      },
      human: {
        status: 0,
        stderr: "",
        stdout: [
          tableLine(["backend", "restarting", "", ""], RESTARTING),
          tableLine(["frontend", "running", "", ""], RESTARTING),
          tableLine(["mail", "running", "", ""], RESTARTING),
          tableLine(["postgres", "running", "healthy", ""], RESTARTING),
          tableLine(["synapse", "running", "", ""], RESTARTING),
          tableLine(["synapse_backend", "running", "", ""], RESTARTING),
          "",
          "Stack is not up: backend keeps restarting (exit status 1).",
          "",
        ].join("\n"),
      },
    });
  });

  it("reports every service absent when nothing runs, and exits 0", () => {
    const sandbox = makeStack();

    const human = pacca(["ps"], { sandbox });
    const json = pacca(["--json", "ps"], { sandbox });
    const envelope: unknown = JSON.parse(json.stdout);

    expect({ envelope, human }).toStrictEqual({
      envelope: {
        command: "ps",
        ok: true,
        schemaVersion: 1,
        result: {
          pages: [],
          services: SERVICES_UP.map(({ name, repo }) => ({
            name,
            repo,
            ...ABSENT,
          })),
          up: false,
        },
      },
      human: {
        status: 0,
        stderr: "",
        stdout: [
          "backend          absent",
          "frontend         absent",
          "mail             absent",
          "postgres         absent",
          "synapse          absent",
          "synapse_backend  absent",
          "",
          "Stack is not running. Start it with pacca up.",
          "",
        ].join("\n"),
      },
    });
  });

  it("asks no page of a service that is not running", async () => {
    const sandbox = makeStack();
    const env = { PACCA_TEST_DOCKER_PORTS: `backend=${await silentPort()}` };

    startStack(sandbox, { ...env, PACCA_TEST_DOCKER_FAIL: "up" });

    const { status, stdout } = pacca(["--json", "ps"], { env, sandbox });
    const envelope = EnvelopeSchema.parse(JSON.parse(stdout));

    expect({ status, pages: envelope.result.pages }).toStrictEqual({
      pages: [],
      status: 0,
    });
  });

  it("names the repository a service builds from when the build context reaches its checkout through a symlink", () => {
    const sandbox = makeWorkspaceSandbox();
    const real = path.join(sandbox.root, "elsewhere", "pacca-cortex-api");

    const clone = (repo: string) => {
      symlinkSync(
        path.join("..", "..", repo),
        path.join(sandbox.cwd, ".pacca", "checkouts", repo)
      );
    };

    mkdirSync(real, { recursive: true });
    mkdirSync(path.join(sandbox.cwd, "pacca-control-plane"));
    symlinkSync(real, path.join(sandbox.cwd, "pacca-cortex-api"));
    clone("pacca-control-plane");
    clone("pacca-cortex-api");
    writeFileSync(
      path.join(sandbox.cwd, "pacca-control-plane", "docker-compose.yml"),
      "services: {}\n"
    );

    const { status, stdout } = pacca(["--json", "ps"], { sandbox });
    const envelope = EnvelopeSchema.parse(JSON.parse(stdout));

    expect({
      status,
      backend: envelope.result.services.find(({ name }) => name === "backend"),
    }).toStrictEqual({
      backend: service("backend", "pacca-cortex-api", ABSENT),
      status: 0,
    });
  });

  it("reads ps rows printed as one array as it reads one row per line", () => {
    const sandbox = makeStack();

    startStack(sandbox, { PACCA_TEST_DOCKER_FAIL: "up" });

    const lines = pacca(["--json", "ps"], { sandbox });

    const array = pacca(["--json", "ps"], {
      sandbox,
      env: { PACCA_TEST_DOCKER_PS_FORM: "array" },
    });

    expect(array).toStrictEqual(lines);
  });

  it.each([
    { project: "pacca-control-plane", shell: {} },
    {
      project: "pacca-test",
      shell: { COMPOSE_PROJECT_NAME: "pacca-test" },
    },
  ])(
    "calls compose as project $project with the compose file's real path, from its directory, with each linked repository's checkout variable",
    ({ project, shell }) => {
      const sandbox = makeStack([
        "pacca-control-plane",
        "pacca-cortex-api",
        "pacca-cortex-ui",
      ]);

      const { status } = pacca(["ps"], {
        sandbox,
        env: {
          ...shell,
          PACCA_CORTEX_API_DIR: "/elsewhere/pacca-cortex-api",
          PACCA_SYNAPSE_API_DIR: "/elsewhere/pacca-synapse-api",
        },
      });

      const head = ["compose", "-p", project, "-f", composeFileOf(sandbox)];

      const env = {
        COMPOSE_PROJECT_NAME: project,
        PACCA_CONTROL_PLANE_DIR: plane(sandbox),
        PACCA_CORTEX_API_DIR: path.join(sandbox.cwd, "pacca-cortex-api", "dev"),
        PACCA_CORTEX_UI_DIR: path.join(sandbox.cwd, "pacca-cortex-ui", "dev"),
      };

      expect({ status, calls: dockerCalls(sandbox) }).toStrictEqual({
        calls: [
          {
            env,
            args: [
              ...head,
              "config",
              "--format",
              "json",
              "--no-env-resolution",
            ],
            cwd: plane(sandbox),
            overrides: [],
          },
          {
            env,
            args: [...head, "ps", "--all", "--format", "json"],
            cwd: plane(sandbox),
            overrides: [],
          },
        ],
        status: 0,
      });
    }
  );
});

const DAEMON_WORDS =
  "failed to connect to the docker API at unix:///var/run/docker.sock; check if the path is correct and if the daemon is running: dial unix /var/run/docker.sock: connect: no such file or directory";

describe("pacca ps failures", () => {
  it("exits 1 with PACCA_TOOL_MISSING when docker is not on PATH", () => {
    const sandbox = makeStack();

    expect(
      pacca(["ps"], { sandbox, env: { PATH: binWith(sandbox, {}) } })
    ).toStrictEqual({
      status: 1,
      stderr: problemText(
        "PACCA_TOOL_MISSING",
        "docker is not on PATH, and `pacca ps` needs it",
        "install Docker Desktop or Docker Engine, then run `pacca ps` again"
      ),
      stdout: "",
    });
  });

  it("exits 1 with PACCA_DOCKER_DAEMON_DOWN when docker's daemon does not answer", () => {
    const sandbox = makeStack();

    expect(
      pacca(["ps"], { sandbox, env: { PACCA_TEST_DOCKER_DAEMON: "down" } })
    ).toStrictEqual({
      status: 1,
      stderr: `${DAEMON_WORDS}\n${problemText(
        "PACCA_DOCKER_DAEMON_DOWN",
        "docker's daemon does not answer `docker info`, and `pacca ps` needs it",
        "start Docker Desktop or the docker daemon (`sudo service docker start`), or join the docker group, then run `pacca ps` again"
      )}`,
      stdout: "",
    });
  });

  it("exits 1 with PACCA_TOOL_MISSING, naming the compose plugin, when docker has none", () => {
    const sandbox = makeStack();

    expect(
      pacca(["ps"], { sandbox, env: { PACCA_TEST_DOCKER_COMPOSE: "missing" } })
    ).toStrictEqual({
      status: 1,
      stderr: `docker: unknown command: docker compose\n${problemText(
        "PACCA_TOOL_MISSING",
        "docker has no compose plugin of version 2 or later, and `pacca ps` needs it",
        "install the Docker Compose plugin, then run `pacca ps` again"
      )}`,
      stdout: "",
    });
  });

  it.each([{ args: [] }, { args: ["--quiet"] }])(
    "prints compose's own words, then PACCA_COMPOSE_UNREADABLE, when compose cannot read the file, with $args",
    ({ args }) => {
      const sandbox = makeStack();

      expect(
        pacca([...args, "ps"], {
          sandbox,
          env: { PACCA_TEST_DOCKER_FAIL: "config" },
        })
      ).toStrictEqual({
        status: 1,
        stderr: `yaml: line 3: mapping values are not allowed in this context\n${problemText(
          "PACCA_COMPOSE_UNREADABLE",
          `compose cannot read '${composeFileOf(sandbox)}': \`docker compose config\` exited with status 1`,
          "fix the compose file as compose's message above says, then run `pacca ps` again"
        )}`,
        stdout: "",
      });
    }
  );

  it("exits 1 with PACCA_COMPOSE_UNREADABLE, and calls no docker, when pacca-control-plane has no checkout", () => {
    const sandbox = makeWorkspaceSandbox();

    makeCheckouts(sandbox.cwd, ["pacca-cortex-api"]);

    const run = pacca(["ps"], { sandbox });

    expect({ run, calls: dockerCalls(sandbox) }).toStrictEqual({
      calls: [],
      run: {
        status: 1,
        stderr: problemText(
          "PACCA_COMPOSE_UNREADABLE",
          "pacca-control-plane has no checkout, so there is no compose file to read",
          "run `pacca sync pacca-control-plane`, then run `pacca ps` again"
        ),
        stdout: "",
      },
    });
  });

  it("exits 1 with PACCA_COMPOSE_UNREADABLE when the checkout has no compose file", () => {
    const sandbox = makeWorkspaceSandbox();

    makeCheckouts(sandbox.cwd, ["pacca-control-plane"]);

    expect(pacca(["ps"], { sandbox })).toStrictEqual({
      status: 1,
      stderr: problemText(
        "PACCA_COMPOSE_UNREADABLE",
        `pacca-control-plane's checkout has no compose file '${path.join(realpathSync(plane(sandbox)), "docker-compose.yml")}'`,
        "link pacca-control-plane to a branch whose checkout has docker-compose.yml with `pacca link pacca-control-plane <branch>`, then run `pacca ps` again"
      ),
      stdout: "",
    });
  });
});
