import { openStack } from "../adapters/compose.ts";
import type { Runner } from "../adapters/run.ts";
import { linesOf, resolveServices } from "../domain/logs.ts";
import type { LogsRequest } from "../domain/logs.ts";
import { PaccaError } from "../domain/problems.ts";
import type { LogsResult } from "../domain/results.ts";
import { workspaceDir } from "../domain/workspace.ts";
import type { WorkspaceLookup } from "../domain/workspace.ts";

interface LogsInput {
  readonly request: LogsRequest;
  readonly runner: Runner;
  readonly settings: { readonly composeProject: string };
  readonly workspace: WorkspaceLookup;
}

const namedServices = async ({
  request,
  runner,
  settings,
  workspace,
}: LogsInput) => {
  const stack = await openStack({
    runner,
    project: settings.composeProject,
    variant: "logs",
    workspace: workspaceDir(workspace),
  });

  const { problems, services } = resolveServices(
    request.names,
    await stack.config(),
    stack.checkouts
  );

  const [first, ...rest] = problems;

  if (first !== undefined) {
    throw new PaccaError([first, ...rest]);
  }

  return { services, stack };
};

export const showLogs = async (
  input: LogsInput,
  toStdout: (text: string) => void
) => {
  const { services, stack } = await namedServices(input);
  const { follow, since, tail } = input.request;

  await stack.logs({ follow, services, since, tail, prefix: true }, toStdout);
};

export const readLogs = async (input: LogsInput) => {
  const { services, stack } = await namedServices(input);
  const { since, tail } = input.request;
  const read: LogsResult["services"][number][] = [];

  for (const service of services) {
    // oxlint-disable-next-line no-await-in-loop -- one call at a time: the first that fails stops the rest, so compose's message prints once
    const text = await stack.logs({
      since,
      tail,
      follow: false,
      prefix: false,
      services: [service],
    });

    read.push({ service, lines: linesOf(text) });
  }

  return { problems: [], value: { services: read } satisfies LogsResult };
};
