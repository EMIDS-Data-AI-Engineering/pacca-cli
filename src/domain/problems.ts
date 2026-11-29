import type { ExitStatus } from "./exit.ts";

export interface ProblemFields {
  readonly PACCA_UNEXPECTED: { readonly cause: unknown };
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
  PACCA_USAGE: 2,
} as const satisfies Record<ProblemCode, ExitStatus>;
