import { describe, expect, it } from "vite-plus/test";

import { failed, renderEnvelope, succeeded } from "./envelope.ts";

const ERROR = {
  code: "PACCA_USAGE",
  message: "no command given",
  fix: "run it",
};

describe(renderEnvelope, () => {
  it("writes a success as one line, in the order the README shows", () => {
    expect(renderEnvelope(succeeded("status", { links: [] }))).toBe(
      '{"schemaVersion":1,"command":"status","ok":true,"result":{"links":[]}}\n'
    );
  });

  it("writes a failure with its errors and no result", () => {
    expect(renderEnvelope(failed(null, [ERROR]))).toBe(
      `{"schemaVersion":1,"command":null,"ok":false,"errors":[${JSON.stringify(ERROR)}]}\n`
    );
  });

  it("writes a failure with its errors, then the result it still has", () => {
    expect(renderEnvelope(failed("doctor", [ERROR], { checks: [] }))).toBe(
      `{"schemaVersion":1,"command":"doctor","ok":false,"errors":[${JSON.stringify(ERROR)}],"result":{"checks":[]}}\n`
    );
  });
});
