import { defineDiagnostics } from "nostics";
import type { Diagnostic } from "nostics";

import type {
  Problem,
  ProblemCode,
  ProblemFields,
} from "../domain/problems.ts";

type Text<Code extends ProblemCode> = (fields: ProblemFields[Code]) => string;

interface Entry<Code extends ProblemCode> {
  readonly example: Problem<Code>;
  readonly fix: Text<Code>;
  readonly why: Text<Code>;
}

type Entries = { readonly [Code in ProblemCode]: Entry<Code> };

export const ENTRIES: Entries = {
  PACCA_UNEXPECTED: {
    example: {
      cause: new TypeError(
        "Cannot read properties of undefined (reading 'name')"
      ),
      code: "PACCA_UNEXPECTED",
    },
    fix: () => "report it as a bug in pacca, with all of this output",
    why: () => "pacca stopped on an error it did not expect",
  },
  PACCA_USAGE: {
    example: {
      code: "PACCA_USAGE",
      command: "status",
      detail: "unknown option '--colour'",
    },
    fix: ({ command }) =>
      command === null
        ? "run `pacca --help` to see the commands and options"
        : `run \`pacca ${command} --help\` to see how to use it`,
    why: ({ detail }) => detail,
  },
};

export const createCatalog = (docsFile?: URL) =>
  defineDiagnostics({
    codes: ENTRIES,
    docsBase: (code) =>
      docsFile === undefined
        ? undefined
        : `${docsFile.href}#${code.toLowerCase()}`,
  });

type Handles = {
  readonly [Code in ProblemCode]: (
    problem: Problem<Code>
  ) => Diagnostic<undefined, Code>;
};

export const toDiagnostic = <Code extends ProblemCode>(
  catalog: Handles,
  problem: Problem<Code>
) => catalog[problem.code](problem);

export const explain = <Code extends ProblemCode>(problem: Problem<Code>) => {
  const { fix, why } = ENTRIES[problem.code];

  return { fix: fix(problem), why: why(problem) };
};
