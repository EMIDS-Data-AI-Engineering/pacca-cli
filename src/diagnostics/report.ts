import { inspect } from "node:util";

import { formatDiagnostic } from "nostics";

import type { Problem } from "../domain/problems.ts";
import { toDiagnostic } from "./catalog.ts";
import type { createCatalog } from "./catalog.ts";

const causeChain = (cause: unknown) => {
  const chain: unknown[] = [];
  let next = cause;

  while (next !== undefined && !chain.includes(next)) {
    chain.push(next);
    next = next instanceof Error ? next.cause : undefined;
  }

  return chain;
};

const describeCause = (cause: unknown, showStack: boolean) => {
  if (!(cause instanceof Error)) {
    return inspect(cause);
  }

  if (showStack && cause.stack !== undefined) {
    return cause.stack;
  }

  return `${cause.name}: ${cause.message}`;
};

export const describeProblem = (
  catalog: ReturnType<typeof createCatalog>,
  problem: Problem
) => {
  const showStack = problem.code === "PACCA_UNEXPECTED";

  return [
    formatDiagnostic(toDiagnostic(catalog, problem)),
    ...causeChain(problem.cause).map(
      (cause) => `caused by: ${describeCause(cause, showStack)}`
    ),
  ].join("\n");
};
