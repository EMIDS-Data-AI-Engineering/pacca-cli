import { alignRows, cell, EMPTY_CELL, listOf } from "./format.ts";
import type { PageStatus, PsResult, ServiceStatus } from "./results.ts";
import { verdictOf } from "./stack-up.ts";
import type { Styles } from "./styles.ts";

const NO_ANSWER = "(no answer)";

const stateCell = ({ state, up }: ServiceStatus, styles: Styles) =>
  up || state === "running" || state === "absent"
    ? cell(state)
    : cell(state, styles.red(state));

const healthCell = ({ health }: ServiceStatus, styles: Styles) => {
  if (health === "unhealthy") {
    return cell(health, styles.red(health));
  }

  if (health === "starting") {
    return cell(health, styles.yellow(health));
  }

  return cell(health ?? "");
};

const urlCell = (page: PageStatus | undefined, styles: Styles) => {
  if (page === undefined) {
    return EMPTY_CELL;
  }

  return page.answers
    ? cell(page.url)
    : cell(
        `${page.url} ${NO_ANSWER}`,
        `${page.url} ${styles.yellow(NO_ANSWER)}`
      );
};

const verdictLine = (services: readonly ServiceStatus[]) => {
  const verdict = verdictOf(services);

  if (verdict.kind === "up") {
    return "Stack is up.";
  }

  return verdict.kind === "not-running"
    ? "Stack is not running. Start it with pacca up."
    : `Stack is not up: ${listOf(verdict.reasons)}.`;
};

export const renderPs = ({ pages, services }: PsResult, styles: Styles) => {
  const rows = services.map((service) => [
    cell(service.name),
    stateCell(service, styles),
    healthCell(service, styles),
    urlCell(
      pages.find((page) => page.service === service.name),
      styles
    ),
  ]);

  const table = alignRows(rows, (cells) => cells).map(({ line }) => line);

  return [
    ...table,
    ...(table.length === 0 ? [] : [""]),
    verdictLine(services),
    "",
  ].join("\n");
};
