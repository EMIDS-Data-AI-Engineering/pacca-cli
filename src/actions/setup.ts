import path from "node:path";

import { removeEmptyDir, removeFile, replaceFile } from "../adapters/files.ts";
import { launcherPlace, readLauncher } from "../adapters/launcher.ts";
import { saveConfig } from "../adapters/saved.ts";
import type { Saved } from "../adapters/saved.ts";
import type { Tolerable } from "../domain/commands.ts";
import { launcherText } from "../domain/launcher.ts";
import { doneLine, noteLine, stepHeader } from "../domain/lines.ts";
import { PaccaError } from "../domain/problems.ts";
import type { Problem } from "../domain/problems.ts";
import type { SetupRemoveResult, SetupResult } from "../domain/results.ts";
import type { Env, Settings } from "../domain/settings.ts";
import type { Styles } from "../domain/styles.ts";
import { workspaceDir } from "../domain/workspace.ts";
import type { WorkspaceLookup } from "../domain/workspace.ts";

const LAUNCHER_MODE = 0o755;

export type SavedKey = "branch" | "fallback";

type Say = (line: (styles: Styles) => string) => void;

interface SetupInput {
  readonly config: { readonly file: string; readonly saved: Saved };
  readonly describe: (problem: Problem<"PACCA_NODE_UNUSABLE">) => string;
  readonly entry: string;
  readonly env: Env;
  readonly given: readonly SavedKey[];
  readonly pid: number;
  readonly say: Say;
  readonly settings: Pick<Settings, SavedKey>;
  readonly tolerated: readonly Problem<Tolerable>[];
  readonly workspace: WorkspaceLookup;
}

/**
 * Saves the workspace, and the branch and fallback that flags give, keeping
 * the saved ones no flag gives, then writes the launcher. It refuses before
 * writing anything when the launcher's place holds someone else's file.
 */
export const setup = async ({
  config,
  describe,
  entry,
  env,
  given,
  pid,
  say,
  settings,
  tolerated,
  workspace,
}: SetupInput) => {
  const variant = "setup";

  say((styles) =>
    stepHeader(
      {
        count: 1,
        index: 1,
        title: "Saving the workspace and writing the launcher",
      },
      styles
    )
  );

  const place = launcherPlace(env);

  const found = await readLauncher(place.file);

  if (found.kind === "foreign") {
    throw new PaccaError([
      { variant, code: "PACCA_LAUNCHER_NOT_PACCAS", launcher: place.file },
    ]);
  }

  const toSave = (key: SavedKey) =>
    given.includes(key) ? settings[key] : config.saved[key];

  const saved = {
    branch: toSave("branch"),
    fallback: toSave("fallback"),
    workspace: workspaceDir(workspace),
  };

  saveConfig(config.file, saved, { pid, variant });

  const replaced = tolerated.some(
    ({ code }) => code === "PACCA_INVALID_CONFIG"
  );

  say((styles) =>
    doneLine(
      replaced
        ? `replaced the invalid config file '${config.file}'`
        : `saved the config file '${config.file}'`,
      styles
    )
  );

  replaceFile(place.file, launcherText({ describe, entry }), {
    pid,
    variant,
    mode: LAUNCHER_MODE,
  });

  say((styles) =>
    doneLine(
      `wrote the launcher '${place.file}', which runs '${entry}' with the node on PATH`,
      styles
    )
  );

  if (!place.onPath) {
    say((styles) =>
      noteLine(
        `'${place.dir}' is not on PATH; add it to PATH to run \`pacca\` from any directory`,
        styles
      )
    );
  }

  return {
    problems: [],
    value: {
      binOnPath: place.onPath,
      branch: saved.branch ?? null,
      configFile: config.file,
      fallback: saved.fallback ?? null,
      launcher: place.file,
      workspace: saved.workspace,
    } satisfies SetupResult,
  };
};

/**
 * Removes pacca's launcher, the config file, and the config's directory when
 * that is left empty. Someone else's launcher stays.
 */
export const removeSetup = async ({
  config,
  env,
  say,
}: Pick<SetupInput, "config" | "env" | "say">) => {
  const variant = "setup --remove";

  say((styles) =>
    stepHeader(
      {
        count: 1,
        index: 1,
        title: "Removing the launcher and the config file",
      },
      styles
    )
  );

  const place = launcherPlace(env);
  const found = await readLauncher(place.file);
  const configDir = path.dirname(config.file);
  const removed: string[] = [];

  if (found.kind === "paccas" && removeFile(place.file, variant)) {
    removed.push(place.file);
  }

  if (removeFile(config.file, variant)) {
    removed.push(config.file);
  }

  if (removeEmptyDir(configDir, variant)) {
    removed.push(configDir);
  }

  const kept = found.kind === "foreign" ? [place.file] : [];

  if (found.kind === "foreign") {
    say((styles) =>
      noteLine(
        `'${place.file}' is not a launcher \`pacca setup\` made, so it stays`,
        styles
      )
    );
  }

  return {
    problems: [],
    value: { kept, removed } satisfies SetupRemoveResult,
  };
};
