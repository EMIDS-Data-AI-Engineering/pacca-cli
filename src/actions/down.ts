import { openStack } from "../adapters/compose.ts";
import type { Runner } from "../adapters/run.ts";
import { doneLine, stepHeader } from "../domain/lines.ts";
import { PaccaError, settled } from "../domain/problems.ts";
import type { Problem } from "../domain/problems.ts";
import type { DownResult } from "../domain/results.ts";
import type { Styles } from "../domain/styles.ts";
import { workspaceDir } from "../domain/workspace.ts";
import type { WorkspaceLookup } from "../domain/workspace.ts";

const VARIANT = "down";

interface DownInput {
  readonly runner: Runner;
  readonly say: (line: (styles: Styles) => string) => void;
  readonly settings: { readonly composeProject: string };
  readonly workspace: WorkspaceLookup;
}

const nothingToStop = (problem: Problem, workspace: string) =>
  problem.code === "PACCA_COMPOSE_UNREADABLE" &&
  (problem.reason.kind === "missing" || problem.reason.kind === "no-checkout")
    ? ({
        workspace,
        code: "PACCA_NOTHING_TO_STOP",
        reason: problem.reason,
      } satisfies Problem)
    : problem;

/**
 * Removes the stack's containers and networks with `docker compose down`,
 * keeping its volumes, so the database survives.
 */
export const down = async ({ runner, say, settings, workspace }: DownInput) => {
  say((styles) =>
    stepHeader({ count: 1, index: 1, title: "Stopping the stack" }, styles)
  );

  const dir = workspaceDir(workspace);
  const project = settings.composeProject;

  const opened = await settled(
    openStack({ project, runner, variant: VARIANT, workspace: dir })
  );

  if ("problems" in opened) {
    const [first, ...rest] = opened.problems;

    throw new PaccaError([nothingToStop(first, dir), ...rest]);
  }

  await opened.value.stepOrFail(["down"]);

  say((styles) =>
    doneLine(
      `removed the containers and networks of the project ${project}, and kept its volumes`,
      styles
    )
  );

  return { problems: [], value: { project } satisfies DownResult };
};
