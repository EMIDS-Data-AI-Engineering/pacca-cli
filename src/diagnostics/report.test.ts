import { describe, expect, it } from "vite-plus/test";

import { plainStyles } from "../domain/styles.ts";
import type { Styles } from "../domain/styles.ts";
import { createCatalog } from "./catalog.ts";
import { describeProblem, envelopeError } from "./report.ts";

const DOCS = new URL("file:///pacca/docs/diagnostics.md");

const unexpected = (cause: unknown, styles: Styles = plainStyles) =>
  describeProblem(
    createCatalog(DOCS),
    { cause, code: "PACCA_UNEXPECTED" },
    styles
  );

const tag = (name: string) => (text: string) => `<${name}>${text}</${name}>`;

const TAGGED: Styles = {
  bold: tag("bold"),
  dim: tag("dim"),
  green: tag("green"),
  magenta: tag("magenta"),
  red: tag("red"),
  teal: tag("teal"),
  yellow: tag("yellow"),
};

const causeLines = (text: string) =>
  text.split("\n").filter((line) => line.startsWith("caused by: "));

describe(describeProblem, () => {
  it("leads with the code, then the fix, then the link to the code's section", () => {
    const [header, fix, see] = unexpected(new Error("boom")).split("\n");

    expect({
      fix: fix?.startsWith("├▶ fix: "),
      header: header?.startsWith("[PACCA_UNEXPECTED] "),
      see,
    }).toStrictEqual({
      fix: true,
      header: true,
      see: "╰▶ see: file:///pacca/docs/diagnostics.md#pacca_unexpected",
    });
  });

  it("prints the code in red when its stream has colour", () => {
    expect(unexpected(new Error("boom"), TAGGED)).toContain(
      "<red>[PACCA_UNEXPECTED]</red>"
    );
  });

  it("follows the cause chain, outermost first", () => {
    const root = new RangeError("root");
    const text = unexpected(new TypeError("outer", { cause: root }));

    expect(causeLines(text)).toStrictEqual([
      "caused by: TypeError: outer",
      "caused by: RangeError: root",
    ]);
  });

  it("shows the stack of an unexpected error", () => {
    expect(unexpected(new TypeError("outer"))).toMatch(
      /^caused by: TypeError: outer\n {4}at /mu
    );
  });

  it("prints a cause that is not an Error as a value", () => {
    expect(causeLines(unexpected({ status: 7 }))).toStrictEqual([
      "caused by: { status: 7 }",
    ]);
  });

  it("stops at a cause it has already printed", () => {
    const first = new Error("first");
    const second = new Error("second", { cause: first });
    first.cause = second;

    expect(causeLines(unexpected(first))).toStrictEqual([
      "caused by: Error: first",
      "caused by: Error: second",
    ]);
  });
});

describe(envelopeError, () => {
  it("gives the code, the message, and the fix the catalog has for it", () => {
    expect(
      envelopeError({
        code: "PACCA_USAGE",
        command: "ps",
        detail: "unexpected argument 'extra'",
      })
    ).toStrictEqual({
      code: "PACCA_USAGE",
      message: "unexpected argument 'extra'",
      fix: "run `pacca ps --help` to see how to use it",
    });
  });

  it("leaves the cause out", () => {
    expect(
      envelopeError({
        cause: new Error("token abc123"),
        code: "PACCA_UNEXPECTED",
      })
    ).toStrictEqual({
      code: "PACCA_UNEXPECTED",
      message: "pacca stopped on an error it did not expect",
      fix: "report it as a bug in pacca, with all of this output",
    });
  });
});
