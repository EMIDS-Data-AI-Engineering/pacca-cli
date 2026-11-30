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

const ServiceSchema = z
  .object({
    build: z.object({ context: z.string() }).optional(),
    command: z.array(z.string()).nullable().optional(),
    env_file: z
      .array(z.object({ path: z.string(), required: z.boolean() }))
      .optional(),
    ports: z
      .array(
        z.object({
          protocol: z.string().optional(),
          published: z.string().optional(),
        })
      )
      .optional(),
  })
  .transform(
    ({ build, command = null, env_file: envFiles = [], ports = [] }) => ({
      command,
      envFiles,
      context: build?.context ?? null,
      ports: ports.flatMap(usablePort),
    })
  );

const StackSchema = z
  .object({ services: z.record(z.string(), ServiceSchema) })
  .transform(({ services }) => ({
    services: Object.entries(services).map(([name, service]) => ({
      name,
      ...service,
    })),
  }));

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

export type Checkouts = ReadonlyMap<string, RepoName>;

export const builtFrom = ({ context }: StackService, checkouts: Checkouts) =>
  context === null ? null : (checkouts.get(context) ?? null);
