import type { ServiceStatus } from "./results.ts";

export const reasonOf = ({ exitCode, health, state }: ServiceStatus) => {
  const exit = exitCode === null ? "" : ` (exit status ${exitCode})`;

  if (state === "restarting") {
    return `keeps restarting${exit}`;
  }

  if (state === "exited") {
    return `exited${exit}`;
  }

  if (state === "absent") {
    return "has no container";
  }

  if (state !== "running") {
    return `is ${state}`;
  }

  return health === "unhealthy" ? "is unhealthy" : "is still starting";
};

export const verdictOf = (services: readonly ServiceStatus[]) => {
  const down = services.filter(({ up }) => !up);

  if (down.length === 0) {
    return { kind: "up" } as const;
  }

  if (services.every(({ state }) => state === "absent")) {
    return { kind: "not-running" } as const;
  }

  return {
    kind: "down",
    names: down.map((service) => service.name),
    reasons: down.map((service) => `${service.name} ${reasonOf(service)}`),
  } as const;
};
