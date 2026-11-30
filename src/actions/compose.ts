import { openStack } from "../adapters/compose.ts";
import { keepOverride, writeOwnOverride } from "../adapters/override.ts";
import type { Runner } from "../adapters/run.ts";
import type { ComposeRequest } from "../domain/compose-args.ts";
import { noteLine } from "../domain/lines.ts";
import { planStopgaps, stopgapNotes } from "../domain/stopgaps.ts";
import type { Styles } from "../domain/styles.ts";
import { workspaceDir } from "../domain/workspace.ts";
import type { WorkspaceLookup } from "../domain/workspace.ts";

interface ComposeInput {
  readonly hold: (held: { readonly release: () => void }) => void;
  readonly pid: number;
  readonly request: ComposeRequest;
  readonly runner: Runner;
  readonly say: (line: (styles: Styles) => string) => void;
  readonly settings: { readonly composeProject: string };
  readonly workspace: WorkspaceLookup;
}

/**
 * Runs docker compose on the stack with the override that the stopgaps give
 * now, and gives compose's exit status. A run that holds the lock keeps
 * `.pacca/override.json`. Any other run passes an override of its own and
 * removes it afterwards, so it never changes the file a lock holder keeps.
 */
export const runCompose = async ({
  hold,
  pid,
  request,
  runner,
  say,
  settings,
  workspace,
}: ComposeInput) => {
  const dir = workspaceDir(workspace);

  const stack = await openStack({
    runner,
    project: settings.composeProject,
    variant: "compose",
    workspace: dir,
  });

  const { services } = await stack.config();
  const { applied, override } = planStopgaps(services, stack.checkouts);

  for (const note of applied.flatMap(stopgapNotes)) {
    say((styles) => noteLine(note, styles));
  }

  if (request.lock) {
    return await stack.attached(
      request,
      keepOverride({ pid, text: override, workspace: dir })
    );
  }

  if (override === null) {
    return await stack.attached(request, null);
  }

  const own = writeOwnOverride(dir, override);

  hold(own);

  try {
    return await stack.attached(request, own.file);
  } finally {
    own.release();
  }
};
