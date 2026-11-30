import { describe, expect, it } from "vite-plus/test";

import { renderPs } from "./ps-view.ts";
import type { PageStatus, PsResult, ServiceStatus } from "./results.ts";
import { plainStyles } from "./styles.ts";
import type { Styles } from "./styles.ts";

const tagged = (tag: string) => (text: string) => `<${tag}>${text}</${tag}>`;

const TAGGED: Styles = {
  bold: tagged("bold"),
  dim: tagged("dim"),
  green: tagged("green"),
  magenta: tagged("magenta"),
  red: tagged("red"),
  teal: tagged("teal"),
  yellow: tagged("yellow"),
};

const service = (
  name: string,
  state: string,
  overrides: Partial<ServiceStatus> = {}
) =>
  ({
    exitCode: state === "absent" ? null : 0,
    health: null,
    name,
    repo: null,
    state,
    up: state === "running",
    ...overrides,
  }) satisfies ServiceStatus;

const page = (label: string, name: string, port: number, answers = true) =>
  ({
    answers,
    label,
    service: name,
    url: `http://localhost:${port}`,
  }) satisfies PageStatus;

const resultOf = (
  services: readonly ServiceStatus[],
  pages: readonly PageStatus[] = []
) =>
  ({
    pages,
    services,
    up: services.every(({ up }) => up),
  }) satisfies PsResult;

describe(renderPs, () => {
  it("shows each service's state, health, and page, then says the stack is up", () => {
    expect(
      renderPs(
        resultOf(
          [
            service("backend", "running", { repo: "pacca-cortex-api" }),
            service("frontend", "running"),
            service("postgres", "running", { health: "healthy" }),
          ],
          [
            page("Cortex UI", "frontend", 3015),
            page("Cortex API", "backend", 8080),
          ]
        ),
        plainStyles
      )
    ).toBe(
      [
        "backend   running           http://localhost:8080",
        "frontend  running           http://localhost:3015",
        "postgres  running  healthy",
        "",
        "Stack is up.",
        "",
      ].join("\n")
    );
  });

  it("names each service that is not up, with why, and marks a page that does not answer", () => {
    expect(
      renderPs(
        resultOf(
          [
            service("backend", "restarting", { exitCode: 1, up: false }),
            service("frontend", "running"),
            service("mail", "absent"),
            service("postgres", "running", { health: "unhealthy", up: false }),
          ],
          [page("Cortex UI", "frontend", 3015, false)]
        ),
        plainStyles
      )
    ).toBe(
      [
        "backend   restarting",
        "frontend  running                http://localhost:3015 (no answer)",
        "mail      absent",
        "postgres  running     unhealthy",
        "",
        "Stack is not up: backend keeps restarting (exit status 1), mail has no container, and postgres is unhealthy.",
        "",
      ].join("\n")
    );
  });

  it("says how to start a stack that is not running", () => {
    expect(
      renderPs(
        resultOf([service("backend", "absent"), service("mail", "absent")]),
        plainStyles
      )
    ).toBe(
      [
        "backend  absent",
        "mail     absent",
        "",
        "Stack is not running. Start it with pacca up.",
        "",
      ].join("\n")
    );
  });

  it("colours a state that keeps a service down red, unhealthy red, starting yellow, and a page with no answer yellow", () => {
    expect(
      renderPs(
        resultOf(
          [
            service("backend", "exited", { exitCode: 1, up: false }),
            service("frontend", "running"),
            service("mail", "absent"),
            service("postgres", "running", { health: "unhealthy", up: false }),
            service("redis", "running", { health: "starting", up: false }),
          ],
          [page("Cortex UI", "frontend", 3015, false)]
        ),
        TAGGED
      ).split("\n")
    ).toStrictEqual([
      "backend   <red>exited</red>",
      "frontend  running             http://localhost:3015 <yellow>(no answer)</yellow>",
      "mail      absent",
      "postgres  running  <red>unhealthy</red>",
      "redis     running  <yellow>starting</yellow>",
      "",
      "Stack is not up: backend exited (exit status 1), mail has no container, postgres is unhealthy, and redis is still starting.",
      "",
    ]);
  });

  it("says a stack with no services is up, with no table", () => {
    expect(renderPs(resultOf([]), plainStyles)).toBe("Stack is up.\n");
  });
});
