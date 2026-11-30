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

describe(parseStack, () => {
  it("reads each service in the config's order: its build context, its command, the ports it publishes, and its env files", () => {
    expect(parsedFrom(CONFIG)).toStrictEqual({
      ok: true,
      stack: {
        services: [
          {
            command: ["uvicorn", "main:app", "--reload"],
            context: "/work/pacca-cortex-api/dev",
            envFiles: [
              { path: "/work/plane/.env.session-signing", required: false },
            ],
            name: "backend",
            ports: [8080],
          },
          {
            command: null,
            context: null,
            envFiles: [],
            name: "mail",
            ports: [1080, 1025],
          },
          {
            command: null,
            context: null,
            envFiles: [],
            name: "redis",
            ports: [],
          },
        ],
      },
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
