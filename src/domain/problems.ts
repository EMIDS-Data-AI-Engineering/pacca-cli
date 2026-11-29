import type { ExitStatus } from "./exit.ts";

export interface ProblemFields {
  readonly PACCA_UNEXPECTED: { readonly cause: unknown };
  readonly PACCA_UNKNOWN_COMMAND: {
    readonly closest: string | null;
    readonly name: string;
  };
  readonly PACCA_UNKNOWN_REPO: {
    readonly closest: string | null;
    readonly name: string;
  };
  readonly PACCA_USAGE: {
    readonly command: string | null;
    readonly detail: string;
  };
}

export type ProblemCode = keyof ProblemFields;

export type Problem<Code extends ProblemCode = ProblemCode> = {
  readonly [C in Code]: {
    readonly cause?: unknown;
    readonly code: C;
  } & ProblemFields[C];
}[Code];

export const EXIT_STATUS_BY_CODE = {
  PACCA_UNEXPECTED: 1,
  PACCA_UNKNOWN_COMMAND: 2,
  PACCA_UNKNOWN_REPO: 2,
  PACCA_USAGE: 2,
} as const satisfies Record<ProblemCode, ExitStatus>;

export type Problems = readonly [Problem, ...Problem[]];

export class PaccaError extends Error {
  readonly problems: Problems;

  constructor(problems: Problems) {
    super(problems.map(({ code }) => code).join(", "));
    this.name = "PaccaError";
    this.problems = problems;
  }
}

export const exitStatusOf = (problems: Problems) =>
  Math.max(...problems.map(({ code }) => EXIT_STATUS_BY_CODE[code]));
