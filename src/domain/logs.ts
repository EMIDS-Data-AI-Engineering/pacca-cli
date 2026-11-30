import type { Problem, ServiceReason } from "./problems.ts";
import { findRepo } from "./repos.ts";
import { builtFrom } from "./stack.ts";
import type { Checkouts, Stack } from "./stack.ts";

export const DEFAULT_TAIL = 100;

const DIGITS = /^\d+$/u;

export const parseTail = (text: string) => {
  const tail = Number(text);

  return DIGITS.test(text) && Number.isSafeInteger(tail) ? tail : null;
};

export interface LogsRequest {
  readonly follow: boolean;
  readonly names: readonly string[];
  readonly since: string | null;
  readonly tail: number;
}

const resolveName = (
  name: string,
  { services }: Stack,
  checkouts: Checkouts
) => {
  const all = services.map((service) => service.name);

  const unknown = (reason: ServiceReason) =>
    ({
      ok: false,
      problem: {
        name,
        reason,
        code: "PACCA_UNKNOWN_SERVICE",
        services: all,
      } satisfies Problem,
    }) as const;

  if (all.includes(name)) {
    return { ok: true, service: name } as const;
  }

  const repo = findRepo(name);

  if (repo === null) {
    return unknown({ kind: "unknown" });
  }

  const built = services
    .filter((service) => builtFrom(service, checkouts) === repo)
    .map((service) => service.name);

  const [only, ...more] = built;

  if (only === undefined) {
    return unknown({ repo, kind: "no-service" });
  }

  return more.length === 0
    ? ({ ok: true, service: only } as const)
    : unknown({ built, repo, kind: "several" });
};

export const resolveServices = (
  names: readonly string[],
  stack: Stack,
  checkouts: Checkouts
) => {
  const resolved = [...new Set(names)].map((name) =>
    resolveName(name, stack, checkouts)
  );

  return {
    problems: resolved.flatMap((one) => (one.ok ? [] : [one.problem])),
    services: [
      ...new Set(resolved.flatMap((one) => (one.ok ? [one.service] : []))),
    ],
  };
};

export interface LogsCall {
  readonly follow: boolean;
  readonly prefix: boolean;
  readonly services: readonly string[];
  readonly since: string | null;
  readonly tail: number;
}

export const logsArgs = ({
  follow,
  prefix,
  services,
  since,
  tail,
}: LogsCall) => [
  "logs",
  "--no-color",
  `--tail=${tail}`,
  ...(since === null ? [] : [`--since=${since}`]),
  ...(follow ? ["--follow"] : []),
  ...(prefix ? [] : ["--no-log-prefix"]),
  "--",
  ...services,
];

export const linesOf = (text: string) => {
  const lines = text.split("\n");

  return lines.at(-1) === "" ? lines.slice(0, -1) : lines;
};
