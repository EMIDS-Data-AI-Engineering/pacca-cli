import { describe, expect, it } from "vite-plus/test";

import type { Json } from "./envelope.ts";
import { builtFrom, parseStack } from "./stack.ts";
import type { Checkouts } from "./stack.ts";

const port = (
  published: string,
  more: { readonly protocol?: string } = {}
) => ({
  mode: "ingress",
  protocol: "tcp",
  published,
  target: 80,
  ...more,
});

const CONFIG = {
  name: "pacca-control-plane",
  services: {
    backend: {
      build: {
        context: "/work/pacca-cortex-api/dev",
        dockerfile: "Dockerfile",
      },
      command: ["uvicorn", "main:app", "--reload"],
      env_file: [{ path: "/work/plane/.env.session-signing", required: false }],
      environment: { DATABASE_URL: "postgresql://postgres/pacca" },
      ports: [port("8080")],
      volumes: [
        { source: "/work/pacca-cortex-api/dev", target: "/app", type: "bind" },
      ],
    },
    mail: {
      image: "maildev/maildev",
      ports: [port("1080"), port("1025")],
    },
    redis: { command: null, image: "redis:7-alpine" },
  },
  volumes: {},
};

const parsedFrom = (config: Json) => parseStack(JSON.stringify(config));

const portsOf = (ports: readonly Json[]) => {
  const parsed = parsedFrom({ services: { web: { ports } } });

  return parsed.ok ? parsed.stack.services[0]?.ports : parsed.reason;
};

const SECRET = "hunter2";

const databaseFrom = (environment: Json) => {
  const parsed = parsedFrom({
    services: { api: { environment }, postgres: { image: "postgres:16" } },
  });

  return parsed.ok ? parsed.stack.services[0]?.database : parsed.reason;
};

describe(parseStack, () => {
  it("reads each service in the config's order: its build context, its command, the ports it publishes, and its env files", () => {
    expect(parsedFrom(CONFIG)).toStrictEqual({
      ok: true,
      stack: {
        services: [
          {
            command: ["uvicorn", "main:app", "--reload"],
            context: "/work/pacca-cortex-api/dev",
            database: null,
            envFiles: [
              { path: "/work/plane/.env.session-signing", required: false },
            ],
            mounts: ["/work/pacca-cortex-api/dev"],
            name: "backend",
            ports: [8080],
            volumes: [],
          },
          {
            command: null,
            context: null,
            database: null,
            envFiles: [],
            mounts: [],
            name: "mail",
            ports: [1080, 1025],
            volumes: [],
          },
          {
            command: null,
            context: null,
            database: null,
            envFiles: [],
            mounts: [],
            name: "redis",
            ports: [],
            volumes: [],
          },
        ],
        volumes: new Map(),
      },
    });
  });

  it.each([
    {
      expected: { schema: null, service: "postgres" },
      url: `postgresql+asyncpg://pacca:${SECRET}@postgres:5432/ppm_ai`,
      what: "a Postgres URL with no options",
    },
    {
      expected: { schema: "code_connector", service: "postgres" },
      url: `postgresql+psycopg://pacca:${SECRET}@postgres:5432/ppm_ai?options=-csearch_path%3Dcode_connector`,
      what: "a search_path in the options, URL-decoded",
    },
    {
      expected: { schema: "work_items", service: "postgres" },
      url: "postgres://postgres/ppm_ai?options=-c%20search_path%3Dwork_items",
      what: "a search_path after `-c` and a space",
    },
    {
      expected: { schema: null, service: "postgres" },
      url: 'postgresql://postgres/x?options=-csearch_path%3D"x";drop',
      what: "a search_path that is not a plain identifier",
    },
    {
      expected: { schema: null, service: "postgres" },
      url: "postgresql://postgres/x?options=-csearch_path%3D9lives",
      what: "a search_path that starts with a digit",
    },
    {
      expected: null,
      url: `postgresql://pacca:${SECRET}@db.example.com:5432/ppm_ai`,
      what: "a host that is not a service of the stack",
    },
    {
      expected: null,
      url: "mysql://postgres/ppm_ai",
      what: "a URL that does not start with postgres",
    },
    {
      expected: null,
      url: "postgresql://[bad",
      what: "a URL that does not parse",
    },
  ])("reads $what", ({ expected, url }) => {
    expect(databaseFrom({ DATABASE_URL: url })).toStrictEqual(expected);
  });

  it("reads DATABASE_URL from an environment given as a list", () => {
    expect(
      databaseFrom([
        "LOG_LEVEL=info",
        "DATABASE_URL=postgresql://postgres/x?options=-csearch_path%3Dsynapse",
      ])
    ).toStrictEqual({ schema: "synapse", service: "postgres" });
  });

  it.each([
    { environment: { LOG_LEVEL: "info" }, what: "no DATABASE_URL" },
    {
      environment: { DATABASE_URL: null },
      what: "a DATABASE_URL with no value",
    },
    { environment: ["LOG_LEVEL=info"], what: "a list without DATABASE_URL" },
  ])("gives no database for $what", ({ environment }) => {
    expect(databaseFrom(environment)).toBeNull();
  });

  it("keeps no credential from a DATABASE_URL", () => {
    const parsed = parsedFrom({
      services: {
        api: {
          environment: {
            DATABASE_URL: `postgresql://pacca:${SECRET}@postgres/x?options=-csearch_path%3Dapi`,
          },
        },
        postgres: { image: "postgres:16" },
      },
    });

    expect(JSON.stringify(parsed)).not.toContain(SECRET);
  });

  it("reads bind mounts, named volumes, and the name compose gives each volume", () => {
    const parsed = parsedFrom({
      services: {
        postgres: {
          volumes: [
            {
              source: "postgres_data",
              target: "/var/lib/postgresql/data",
              type: "volume",
            },
            {
              source: "/work/plane/init.sql",
              target: "/init.sql",
              type: "bind",
            },
            { target: "/tmp", type: "tmpfs" },
          ],
        },
      },
      volumes: {
        postgres_data: { name: "pacca_postgres_data" },
        scratch: {},
      },
    });

    expect(
      parsed.ok && {
        mounts: parsed.stack.services[0]?.mounts,
        names: parsed.stack.volumes,
        volumes: parsed.stack.services[0]?.volumes,
      }
    ).toStrictEqual({
      mounts: ["/work/plane/init.sql"],
      names: new Map([
        ["postgres_data", "pacca_postgres_data"],
        ["scratch", "scratch"],
      ]),
      volumes: ["postgres_data"],
    });
  });

  it.each([
    { name: "a udp port", ports: [port("5353", { protocol: "udp" })] },
    { name: "a range of ports", ports: [port("8000-8010")] },
    { name: "an empty published port", ports: [port("")] },
    { name: "no published port", ports: [{ protocol: "tcp", target: 80 }] },
    { name: "port 0", ports: [port("0")] },
    { name: "a port above 65535", ports: [port("65536")] },
    { name: "a port with a sign", ports: [port("+80")] },
  ])("skips $name", ({ ports }) => {
    expect(portsOf([...ports, port("65535")])).toStrictEqual([65_535]);
  });

  it("takes a port that names no protocol as tcp", () => {
    expect(portsOf([{ published: "3015", target: 80 }])).toStrictEqual([3015]);
  });

  it("says the text is not JSON", () => {
    expect(parseStack("services:\n  backend: {}\n")).toStrictEqual({
      ok: false,
      reason: { kind: "not-json" },
    });
  });

  it.each([
    { config: { name: "x" }, path: "services" },
    { config: [], path: "" },
    {
      config: { services: { mail: { ports: [{ published: 1080 }] } } },
      path: "services.mail.ports.0.published",
    },
    {
      config: { services: { backend: { build: "/work/api" } } },
      path: "services.backend.build",
    },
    {
      config: { services: { backend: { env_file: ["/work/.env"] } } },
      path: "services.backend.env_file.0",
    },
    {
      config: { services: { backend: { command: "uvicorn main:app" } } },
      path: "services.backend.command",
    },
  ])(
    "names the path of the first field not in the form it reads, $path, and never its value",
    ({ config, path }) => {
      expect(parsedFrom(config)).toStrictEqual({
        ok: false,
        reason: { kind: "bad-shape", path },
      });
    }
  );
});

describe(builtFrom, () => {
  const CHECKOUTS: Checkouts = new Map([
    ["/work/pacca-cortex-api/dev", "pacca-cortex-api"],
  ]);

  it("names the repository whose checkout is the service's build context, and null for any other context or none", () => {
    const parsed = parsedFrom({
      services: {
        backend: { build: { context: "/work/pacca-cortex-api/dev" } },
        frontend: { build: { context: "/work/pacca-cortex-api/dev/ui" } },
        mail: { image: "maildev/maildev" },
      },
    });

    expect(
      parsed.ok &&
        parsed.stack.services.map((service) => builtFrom(service, CHECKOUTS))
    ).toStrictEqual(["pacca-cortex-api", null, null]);
  });
});
