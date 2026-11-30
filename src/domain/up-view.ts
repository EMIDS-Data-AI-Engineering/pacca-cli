import { alignRows, cell, durationOf, lines, shellCommand } from "./format.ts";
import type { UpResult } from "./results.ts";
import { renderHints } from "./status-view.ts";
import type { Styles } from "./styles.ts";
import { renderLeft } from "./sync-view.ts";

const INDENT = "  ";

/**
 * What `up` prints on stdout once the stack is up: the time it took, where
 * each page answers, how to read the logs and stop the stack, then each
 * repository a sync left alone, then the half-running hints. `pacca` is how
 * to run pacca on this workspace.
 */
export const renderUp = (
  { hints, left, pages, tookMs }: UpResult,
  { pacca }: { readonly pacca: readonly string[] },
  styles: Styles
) => {
  const table = alignRows(pages, ({ label, url }) => [cell(label), cell(url)]);

  return [
    lines([
      `Stack is up (${durationOf(tookMs)})`,
      "",
      ...table.map(({ line }) => `${INDENT}${line}`),
      ...(table.length === 0 ? [] : [""]),
      `${INDENT}Logs   ${shellCommand([...pacca, "logs"])} <service>`,
      `${INDENT}Stop   ${shellCommand([...pacca, "down"])}`,
    ]),
    renderLeft(left),
    hints.length === 0 ? "" : `\n${renderHints(hints, styles)}`,
  ].join("");
};

/** What `up` prints on stdout when it fails: each repository left alone. */
export const renderUpFailed = ({ left }: UpResult) => renderLeft(left);
