import { setTimeout as sleep } from "node:timers/promises";

import { openStack } from "../adapters/compose.ts";
import type { ComposeStack } from "../adapters/compose.ts";
import { answers } from "../adapters/http.ts";
import { keepOverride } from "../adapters/override.ts";
import type { Runner } from "../adapters/run.ts";
import { refuseNewWorkspace, workspaceFlag } from "../adapters/workspace.ts";
import type { Variant } from "../domain/commands.ts";
import { halfRunning, hintsLeftOutNote } from "../domain/half-running.ts";
import { serviceStates } from "../domain/health.ts";
import { doneLine, noteLine, stepHeader } from "../domain/lines.ts";
import { linesOf } from "../domain/logs.ts";
import {
  missingPageNotes,
  PAGE_TRIES,
  pagesOf,
  waitForPage,
} from "../domain/pages.ts";
import { PaccaError, settled } from "../domain/problems.ts";
import type { RepoName } from "../domain/repos.ts";
import type {
  LeftRepo,
  MissingEnvFile,
  Page,
  UpResult,
} from "../domain/results.ts";
import type { Settings } from "../domain/settings.ts";
import type { Stack } from "../domain/stack.ts";
import { planStopgaps, stopgapNotes } from "../domain/stopgaps.ts";
import type { AppliedStopgap } from "../domain/stopgaps.ts";
import type { Styles } from "../domain/styles.ts";
import type { WorkspaceLookup } from "../domain/workspace.ts";
import { shownPath } from "../utils/paths.ts";
import { requireCheckouts } from "./checkouts.ts";
import { checkComposeFile } from "./compose-check.ts";
import { prepareEnvFiles } from "./env-files.ts";
import { composeBuild, migrateDatabases, planOf } from "./migrate.ts";
import { checkPrerequisites } from "./prerequisites.ts";
import { readRepos } from "./status.ts";
import { syncTitle, syncWorkspace } from "./sync.ts";

type Say = (line: (styles: Styles) => string) => void;

const STEPS = 8;

const RUNNER_REPO: RepoName = "pacca-agent-runner";

const RUNNER_IMAGE = "synapse-runner:ci";

const LOG_LINES = 12;

const NOTHING_SHOWN = { hints: [], pages: [] } as const;

interface UpInput {
  readonly beforeStep: () => Promise<void>;
  readonly config: {
    readonly saved: { readonly workspace?: string | undefined };
  };
  readonly pid: number;
  readonly repos: readonly RepoName[];
  readonly request: { readonly sync: boolean };
  readonly runner: Runner;
  readonly say: Say;
  readonly settings: Settings;
  readonly takeLock: () => void;
  readonly workspace: WorkspaceLookup;
}

interface Run {
  readonly cwd: string;
  readonly dir: string;
  readonly runner: Runner;
  readonly say: Say;
  readonly variant: Variant;
}

const buildRunnerImage = async (
  { cwd, dir, runner, say, variant }: Run,
  { skip, stack }: { readonly skip: boolean; readonly stack: ComposeStack }
) => {
  if (skip) {
    say((styles) =>
      noteLine(
        "skipped the agent runner image, because PACCA_SKIP_RUNNER_IMAGE is 1",
        styles
      )
    );

    return;
  }

  const checkout = [...stack.checkouts].find(
    ([, repo]) => repo === RUNNER_REPO
  )?.[0];

  if (checkout === undefined) {
    throw new PaccaError([
      {
        variant,
        code: "PACCA_NOT_SYNCED",
        reason: { kind: "some", repos: [RUNNER_REPO] },
        workspace: dir,
      },
    ]);
  }

  const args = ["build", "-q", "-t", RUNNER_IMAGE, checkout];
  const ran = await runner.run("docker", args, { variant, cwd: dir });

  if (ran.code !== 0) {
    runner.showTail(ran.tail);

    throw new PaccaError([
      {
        variant,
        args: ["docker", ...args],
        code: "PACCA_IMAGE_BUILD_FAILED",
        exit: ran.code,
        signal: ran.signal,
        tail: ran.tail,
      },
    ]);
  }

  say((styles) =>
    doneLine(`built ${RUNNER_IMAGE} from ${shownPath(checkout, cwd)}`, styles)
  );
};

const showLogs = async (
  { runner }: Pick<Run, "runner">,
  stack: ComposeStack,
  services: readonly string[]
) => {
  const read = await Promise.all(
    services.map(async (service) => ({
      service,
      log: await settled(
        stack.logs({
          services: [service],
          follow: false,
          prefix: false,
          since: null,
          tail: LOG_LINES,
        })
      ),
    }))
  );

  for (const { log, service } of read) {
    const shown = "value" in log ? linesOf(log.value) : [];

    if (shown.length > 0) {
      runner.repeatTail(`the last lines of ${service}'s log:`, shown);
    }
  }
};

const applyStopgaps = (
  { dir, say }: Run,
  {
    config,
    pid,
    stack,
  }: {
    readonly config: Stack;
    readonly pid: number;
    readonly stack: ComposeStack;
  }
) => {
  const { applied, override } = planStopgaps(config.services, stack.checkouts);
  const file = keepOverride({ pid, text: override, workspace: dir });

  for (const note of [
    ...applied.flatMap(stopgapNotes),
    ...missingPageNotes(config),
  ]) {
    say((styles) => noteLine(note, styles));
  }

  return { applied, file };
};

const startServices = async (
  run: Run,
  {
    config,
    missingEnvFiles,
    override,
    stack,
  }: {
    readonly config: Stack;
    readonly missingEnvFiles: readonly MissingEnvFile[];
    readonly override: string | null;
    readonly stack: ComposeStack;
  }
) => {
  const ran = await stack.step(["up", "-d", "--wait"], override);

  if (ran.code === 0) {
    run.say((styles) => doneLine("started every service", styles));

    return;
  }

  run.runner.showTail(ran.tail);

  const rows = await settled(stack.ps());

  const notUp =
    "value" in rows
      ? serviceStates(config, rows.value, stack.checkouts).filter(
          ({ up }) => !up
        )
      : [];

  await showLogs(
    run,
    stack,
    notUp.flatMap(({ name, state }) => (state === "absent" ? [] : [name]))
  );

  throw new PaccaError([
    {
      missingEnvFiles,
      code: "PACCA_SERVICE_NOT_UP",
      exit: ran.code,
      services: notUp,
      signal: ran.signal,
      tail: ran.tail,
      variant: run.variant,
    },
    ...("problems" in rows ? rows.problems : []),
  ]);
};

/**
 * Asks each page until it answers, all at once, as `ps` asks. A page that
 * never answers stops the run, after the end of its service's log.
 */
export const checkPages = async ({
  ask,
  missingEnvFiles,
  pages,
  showLog,
  wait,
  variant,
}: {
  readonly ask: (url: string) => Promise<boolean>;
  readonly missingEnvFiles: readonly MissingEnvFile[];
  readonly pages: readonly Page[];
  readonly showLog: (services: readonly string[]) => Promise<void>;
  readonly wait: (ms: number) => Promise<void>;
  readonly variant: Variant;
}) => {
  const asked = await Promise.all(
    pages.map(async (page) => ({
      page,
      answered: await waitForPage(async () => await ask(page.url), wait),
    }))
  );

  const [first, ...rest] = asked.flatMap(({ answered, page }) =>
    answered ? [] : [page]
  );

  if (first === undefined) {
    return;
  }

  await showLog([first, ...rest].map(({ service }) => service));

  throw new PaccaError([
    {
      missingEnvFiles,
      variant,
      code: "PACCA_PAGE_SILENT",
      pages: [first, ...rest],
      tries: PAGE_TRIES,
    },
  ]);
};

const hintsOf = async (
  { dir, runner, say, variant }: Run,
  {
    settings,
    workspaceFlag: flag,
  }: {
    readonly settings: Settings;
    readonly workspaceFlag: string | null;
  }
) => {
  const read = await readRepos({ dir, runner, variant, repos: [] });
  const [problem] = read.problems;

  if (problem !== undefined) {
    say((styles) => noteLine(hintsLeftOutNote(problem), styles));

    return [];
  }

  return halfRunning({
    branch: settings.branch,
    fallback: settings.fallback,
    repos: read.repos,
    workspaceFlag: flag,
  });
};

const chosenDir = ({ chosen }: WorkspaceLookup) => {
  if (chosen === null) {
    throw new Error("`pacca up` ran with no workspace chosen");
  }

  return chosen;
};

/**
 * Checks, syncs when asked, makes the session key, builds, migrates, and
 * starts the stack, then waits until every page answers. Gives what it
 * finished, also when it stops on a problem, and how to run pacca on this
 * workspace.
 */
export const up = async (input: UpInput) => {
  const { request, runner, say, settings, workspace } = input;
  const variant = request.sync ? "up --sync" : "up";
  const chosen = chosenDir(workspace);

  const run: Run = {
    runner,
    say,
    variant,
    cwd: workspace.cwd,
    dir: chosen.dir,
  };

  let left: readonly LeftRepo[] = [];
  let missingEnvFiles: readonly MissingEnvFile[] = [];
  let stopgaps: readonly AppliedStopgap[] = [];

  const resultOf = (finished: Pick<UpResult, "hints" | "pages">) =>
    ({
      ...finished,
      left,
      missingEnvFiles,
      stopgaps,
      tookMs: Math.round(performance.now()),
    }) satisfies UpResult;

  const step = (index: number, title: string) => {
    say((styles) => stepHeader({ index, title, count: STEPS }, styles));
  };

  try {
    await (request.sync
      ? refuseNewWorkspace(chosen)
      : requireCheckouts(chosen.dir, variant));

    step(1, "Checking prerequisites");
    await checkPrerequisites({
      runner,
      say,
      variant,
      cwd: workspace.cwd,
      tools: request.sync ? ["git", "docker"] : ["docker"],
    });

    if (request.sync) {
      step(2, syncTitle(workspace, settings));

      const synced = await syncWorkspace({ ...input, variant }, say);
      const [first, ...rest] = synced.problems;

      ({ left } = synced.value);

      if (first !== undefined) {
        throw new PaccaError([first, ...rest]);
      }
    } else {
      step(2, "Using the checkouts as they are");
      say((styles) => doneLine("every repository has a checkout", styles));
    }

    step(3, "Checking the compose file");

    const stack = await openStack({
      runner,
      variant,
      project: settings.composeProject,
      workspace: chosen.dir,
    });

    const config = await checkComposeFile({
      say,
      stack,
      variant,
      cwd: run.cwd,
    });

    step(4, "Env files");
    missingEnvFiles = await prepareEnvFiles({
      config,
      runner,
      say,
      stack,
      variant,
      cwd: run.cwd,
    });

    step(5, "Agent runner image");
    await buildRunnerImage(run, { stack, skip: settings.skipRunnerImage });

    step(6, "Building the images");
    await composeBuild({ runner, stack, variant }, []);
    say((styles) => doneLine("built every image", styles));

    step(7, "Migrating the database");
    await migrateDatabases({
      config,
      runner,
      say,
      stack,
      variant,
      plan: await planOf(config),
    });

    step(8, "Starting the stack");

    const stopped = applyStopgaps(run, { config, stack, pid: input.pid });

    stopgaps = stopped.applied;

    await startServices(run, {
      config,
      missingEnvFiles,
      stack,
      override: stopped.file,
    });

    const pages = pagesOf(config);

    await checkPages({
      missingEnvFiles,
      pages,
      variant,
      ask: answers,
      showLog: async (services) => {
        await showLogs(run, stack, services);
      },
      wait: async (ms) => {
        await sleep(ms);
      },
    });

    say((styles) =>
      pages.length === 0
        ? noteLine("the compose file publishes no page to ask", styles)
        : doneLine("every page answers", styles)
    );

    const flag = await workspaceFlag(chosen.dir, {
      cwd: workspace.cwd,
      saved: input.config.saved.workspace,
    });

    return {
      pacca: ["pacca", ...(flag === null ? [] : ["-C", flag])],
      problems: [],
      value: resultOf({
        pages,
        hints: await hintsOf(run, { settings, workspaceFlag: flag }),
      }),
    };
  } catch (error) {
    if (error instanceof PaccaError) {
      return {
        pacca: ["pacca"],
        problems: error.problems,
        value: resultOf(NOTHING_SHOWN),
      };
    }

    throw error;
  }
};
