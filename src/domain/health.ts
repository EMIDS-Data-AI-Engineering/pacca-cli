import * as z from "zod";

import { parseJson } from "../utils/json.ts";
import type { Health, ServiceStatus } from "./results.ts";
import { builtFrom } from "./stack.ts";
import type { Checkouts, Stack } from "./stack.ts";

const HEALTHS = [
  "healthy",
  "starting",
  "unhealthy",
] as const satisfies readonly Health[];

const ONE_OFF_LABEL = "com.docker.compose.oneoff=True";

const RowSchema = z
  .object({
    ExitCode: z.number().int().optional(),
    Health: z.enum(HEALTHS).nullable().catch(null),
    Labels: z.string().optional(),
    Service: z.string().min(1),
    State: z.string().min(1),
  })
  .transform((row) => ({
    exitCode: row.ExitCode ?? null,
    health: row.Health,
    oneOff: (row.Labels ?? "").split(",").includes(ONE_OFF_LABEL),
    service: row.Service,
    state: row.State,
  }));

export type ContainerRow = z.output<typeof RowSchema>;

const valuesOf = (text: string) => {
  const whole = parseJson(text);

  const values = whole.ok
    ? [whole.value]
    : text.split("\n").flatMap((line) => {
        const one = parseJson(line);

        return one.ok ? [one.value] : [];
      });

  return values.flatMap((value) => {
    const items: readonly unknown[] = Array.isArray(value) ? value : [value];

    return items;
  });
};

export const parseRows = (text: string) =>
  valuesOf(text).flatMap((value) => {
    const row = RowSchema.safeParse(value);

    return row.success ? [row.data] : [];
  });

const isUp = ({ health, state }: Pick<ContainerRow, "health" | "state">) =>
  state === "running" && health !== "starting" && health !== "unhealthy";

export const serviceStates = (
  { services }: Stack,
  rows: readonly ContainerRow[],
  checkouts: Checkouts
) =>
  services.map((service) => {
    const own = rows.filter(
      (row) => row.service === service.name && !row.oneOff
    );

    const shown = own.find((row) => !isUp(row)) ?? own[0];
    const repo = builtFrom(service, checkouts);

    return shown === undefined
      ? ({
          repo,
          exitCode: null,
          health: null,
          name: service.name,
          state: "absent",
          up: false,
        } satisfies ServiceStatus)
      : ({
          repo,
          exitCode: shown.exitCode,
          health: shown.health,
          name: service.name,
          state: shown.state,
          up: isUp(shown),
        } satisfies ServiceStatus);
  });
