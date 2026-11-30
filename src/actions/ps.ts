import { openStack } from "../adapters/compose.ts";
import { answers } from "../adapters/http.ts";
import type { Runner } from "../adapters/run.ts";
import { serviceStates } from "../domain/health.ts";
import { pagesOf } from "../domain/pages.ts";
import type { PsResult } from "../domain/results.ts";
import { verdictOf } from "../domain/stack-up.ts";
import { workspaceDir } from "../domain/workspace.ts";
import type { WorkspaceLookup } from "../domain/workspace.ts";

interface PsInput {
  readonly runner: Runner;
  readonly settings: { readonly composeProject: string };
  readonly workspace: WorkspaceLookup;
}

export const ps = async ({ runner, settings, workspace }: PsInput) => {
  const stack = await openStack({
    runner,
    project: settings.composeProject,
    variant: "ps",
    workspace: workspaceDir(workspace),
  });

  const config = await stack.config();
  const services = serviceStates(config, await stack.ps(), stack.checkouts);

  const running = new Set(
    services.flatMap(({ name, state }) => (state === "running" ? [name] : []))
  );

  const pages = await Promise.all(
    pagesOf(config)
      .filter(({ service }) => running.has(service))
      .map(async (page) => ({ ...page, answers: await answers(page.url) }))
  );

  return {
    problems: [],
    value: {
      pages,
      services,
      up: verdictOf(services).kind === "up",
    } satisfies PsResult,
  };
};
