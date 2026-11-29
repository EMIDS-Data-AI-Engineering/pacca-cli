import { describe, expect, it } from "vite-plus/test";

import { exitStatusOf, PaccaError } from "./problems.ts";

const USAGE = {
  code: "PACCA_USAGE",
  command: null,
  detail: "no command given",
} as const;

const UNEXPECTED = {
  cause: new Error("boom"),
  code: "PACCA_UNEXPECTED",
} as const;

describe(exitStatusOf, () => {
  it("takes the highest exit status among the problems", () => {
    expect(exitStatusOf([UNEXPECTED, USAGE])).toBe(2);
    expect(exitStatusOf([USAGE, UNEXPECTED])).toBe(2);
    expect(exitStatusOf([UNEXPECTED])).toBe(1);
  });
});

describe(PaccaError, () => {
  it("carries its problems and names their codes", () => {
    const error = new PaccaError([USAGE, UNEXPECTED]);

    expect({
      message: error.message,
      name: error.name,
      problems: error.problems,
    }).toStrictEqual({
      message: "PACCA_USAGE, PACCA_UNEXPECTED",
      name: "PaccaError",
      problems: [USAGE, UNEXPECTED],
    });
  });
});
