import { lines, listOf } from "./format.ts";
import type { SetupRemoveResult, SetupResult } from "./results.ts";
import type { Styles } from "./styles.ts";

/** What `setup` saved, and where `pacca` runs from now. */
export const renderSetup = (
  { binOnPath, branch, fallback, launcher, workspace }: SetupResult,
  styles: Styles
) =>
  lines([
    `Saved ${listOf([
      `the workspace ${workspace}`,
      ...(branch === null ? [] : [`the branch ${styles.magenta(branch)}`]),
      ...(fallback === null
        ? []
        : [`the fallback ${styles.magenta(fallback)}`]),
    ])}.`,
    binOnPath
      ? `The launcher ${launcher} runs pacca from any directory.`
      : `The launcher ${launcher} runs pacca from any directory once its directory is on PATH.`,
  ]);

/** What `setup --remove` took away, and what it left. */
export const renderSetupRemove = ({ kept, removed }: SetupRemoveResult) =>
  lines([
    removed.length === 0
      ? "There was nothing to remove."
      : `Removed ${listOf(removed)}.`,
    ...kept.map((file) => `Kept ${file}, which pacca did not make.`),
  ]);
