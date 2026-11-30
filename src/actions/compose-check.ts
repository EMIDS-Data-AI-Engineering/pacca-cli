import type { ComposeStack } from "../adapters/compose.ts";
import { statOf } from "../adapters/files.ts";
import type { Variant } from "../domain/commands.ts";
import {
  pathFaults,
  readsCheckoutVariables,
  unknownVariables,
} from "../domain/compose-check.ts";
import { doneLine } from "../domain/lines.ts";
import { PaccaError } from "../domain/problems.ts";
import type { Problem } from "../domain/problems.ts";
import type { Styles } from "../domain/styles.ts";
import { shownPath } from "../utils/paths.ts";

const notDirectories = async (paths: readonly string[]) => {
  const found = await Promise.all(
    paths.map(async (dir) => ({ dir, stats: await statOf(dir) }))
  );

  return new Set(
    found.flatMap(({ dir, stats }) =>
      stats?.isDirectory() === true ? [] : [dir]
    )
  );
};

/**
 * Reads the compose config, and stops the run on every way it reaches a
 * checkout other than the one its repository's link leads to: a checkout
 * variable for a repository not in the table, and a build context or bind
 * mount in a repository's directory but outside that checkout, or a build
 * context that is not a directory.
 */
export const checkComposeFile = async ({
  cwd,
  say,
  stack,
  variant,
}: {
  readonly cwd: string;
  readonly say: (line: (styles: Styles) => string) => void;
  readonly stack: ComposeStack;
  readonly variant: Variant;
}) => {
  const config = await stack.config();
  const variables = await stack.variableNames();

  const contexts = config.services.flatMap(({ context }) =>
    context?.startsWith("/") === true ? [context] : []
  );

  const [places, missing] = await Promise.all([
    stack.places(),
    notDirectories(contexts),
  ]);

  const readsVariables = readsCheckoutVariables(variables);

  const [first, ...rest] = [
    ...unknownVariables(variables).map(
      ({ repo, variable }) =>
        ({
          repo,
          variable,
          variant,
          code: "PACCA_UNKNOWN_CHECKOUT_VARIABLE",
          file: stack.file,
        }) satisfies Problem
    ),
    ...pathFaults(config.services, places, missing).map(
      (fault) =>
        ({
          fault,
          readsVariables,
          variant,
          code: "PACCA_COMPOSE_PATH_WRONG",
          file: stack.file,
        }) satisfies Problem
    ),
  ];

  if (first !== undefined) {
    throw new PaccaError([first, ...rest]);
  }

  say((styles) => doneLine(`read ${shownPath(stack.file, cwd)}`, styles));

  return config;
};
