import * as z from "zod";

import { parseJson } from "../utils/json.ts";
import type { RepoName } from "./repos.ts";

const HIGHEST_PORT = 65_535;

const PORT = /^\d+$/u;

const portOf = (published: string) => {
  const port = Number(published);

  return PORT.test(published) && port > 0 && port <= HIGHEST_PORT ? [port] : [];
};

const usablePort = ({
  protocol = "tcp",
  published = "",
}: {
  readonly protocol?: string | undefined;
  readonly published?: string | undefined;
}) => (protocol === "tcp" ? portOf(published) : []);

const SCHEMA_NAME = /^[A-Za-z_]\w*$/u;

/** A Postgres schema name that is a plain identifier, safe to quote in SQL. */
export const SchemaNameSchema = z
  .string()
  .regex(SCHEMA_NAME)
  .brand<"SchemaName">();

export type SchemaName = z.infer<typeof SchemaNameSchema>;

const SEARCH_PATH = /^-c\s*search_path=(?<name>.*)$/u;

const DATABASE_URL = "DATABASE_URL";

const EnvironmentSchema = z
  .union([z.record(z.string(), z.string().nullable()), z.array(z.string())])
  .optional()
  .transform((environment) => {
    if (Array.isArray(environment)) {
      const entry = environment.find((pair) =>
        pair.startsWith(`${DATABASE_URL}=`)
      );

      return entry?.slice(DATABASE_URL.length + 1) ?? null;
    }

    return environment?.[DATABASE_URL] ?? null;
  });

const MountSchema = z.object({
  source: z.string().optional(),
  type: z.string(),
});

const sourcesOf = (
  mounts: readonly z.output<typeof MountSchema>[],
  type: "bind" | "volume"
) =>
  mounts.flatMap((mount) =>
    mount.type === type && mount.source !== undefined ? [mount.source] : []
  );

const databaseOf = (url: string | null, services: ReadonlySet<string>) => {
  const parsed = url?.startsWith("postgres") === true ? URL.parse(url) : null;

  if (parsed === null || !services.has(parsed.hostname)) {
    return null;
  }

  const name = SEARCH_PATH.exec(parsed.searchParams.get("options") ?? "")
    ?.groups?.name;

  const schema = SchemaNameSchema.safeParse(name);

  return {
    schema: schema.success ? schema.data : null,
    service: parsed.hostname,
  };
};

const ServiceSchema = z
  .object({
    build: z.object({ context: z.string() }).optional(),
    command: z.array(z.string()).nullable().optional(),
    env_file: z
      .array(z.object({ path: z.string(), required: z.boolean() }))
      .optional(),
    environment: EnvironmentSchema,
    ports: z
      .array(
        z.object({
          protocol: z.string().optional(),
          published: z.string().optional(),
        })
      )
      .optional(),
    volumes: z.array(MountSchema).optional(),
  })
  .transform(
    ({
      build,
      command = null,
      env_file: envFiles = [],
      environment,
      ports = [],
      volumes = [],
    }) => ({
      command,
      environment,
      envFiles,
      context: build?.context ?? null,
      mounts: sourcesOf(volumes, "bind"),
      ports: ports.flatMap(usablePort),
      volumes: sourcesOf(volumes, "volume"),
    })
  );

const StackSchema = z
  .object({
    services: z.record(z.string(), ServiceSchema),
    volumes: z
      .record(z.string(), z.object({ name: z.string().optional() }))
      .optional(),
  })
  .transform(({ services, volumes = {} }) => {
    const names = new Set(Object.keys(services));

    return {
      services: Object.entries(services).map(
        ([name, { environment, ...service }]) => ({
          name,
          ...service,
          database: databaseOf(environment, names),
        })
      ),
      volumes: new Map(
        Object.entries(volumes).map(([key, { name }]) => [key, name ?? key])
      ),
    };
  });

export type Stack = z.output<typeof StackSchema>;

export type StackService = Stack["services"][number];

export const parseStack = (text: string) => {
  const json = parseJson(text);

  if (!json.ok) {
    return { ok: false, reason: { kind: "not-json" } } as const;
  }

  const parsed = StackSchema.safeParse(json.value);

  if (!parsed.success) {
    const [issue] = parsed.error.issues;

    return {
      ok: false,
      reason: {
        kind: "bad-shape",
        path: (issue?.path ?? []).map(String).join("."),
      },
    } as const;
  }

  return { ok: true, stack: parsed.data } as const;
};

const VariablesSchema = z.record(z.string(), z.unknown());

/**
 * The names of the variables `docker compose config --variables --format
 * json` lists. Compose 5.7 prints an object keyed by name, a shape its
 * reference does not document, so only the keys are read.
 */
export const parseVariables = (text: string) => {
  const json = parseJson(text);

  if (!json.ok) {
    return { ok: false, reason: { kind: "not-json" } } as const;
  }

  const parsed = VariablesSchema.safeParse(json.value);

  return parsed.success
    ? ({ names: Object.keys(parsed.data), ok: true } as const)
    : ({ ok: false, reason: { kind: "bad-shape", path: "" } } as const);
};

export type Checkouts = ReadonlyMap<string, RepoName>;

export const builtFrom = ({ context }: StackService, checkouts: Checkouts) =>
  context === null ? null : (checkouts.get(context) ?? null);
