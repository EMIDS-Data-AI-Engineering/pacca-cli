import path from "node:path";

import { createGit } from "../adapters/git.ts";
import {
  finishOutput,
  fingerprintOf,
  readCheckoutTexts,
  readOutput,
  removeOutput,
  startOutput,
} from "../adapters/install-files.ts";
import { readLink } from "../adapters/links.ts";
import type { Runner } from "../adapters/run.ts";
import { endingOf, listOf, plural, shellCommand } from "../domain/format.ts";
import {
  installRowLine,
  nodeNote,
  removeRowLine,
} from "../domain/install-view.ts";
import {
  KEPT_REASON,
  missingTools,
  outputStateOf,
  plannedFor,
} from "../domain/install.ts";
import type { Planned } from "../domain/install.ts";
import { noteLine, stepHeader } from "../domain/lines.ts";
import { PaccaError, settled } from "../domain/problems.ts";
import type { Problem } from "../domain/problems.ts";
import {
  fingerprintText,
  imageNodeMajor,
  nodeMajorOf,
  OUTPUT_DIRS,
  recipesOf,
} from "../domain/recipes.ts";
import type {
  CheckoutTexts,
  OutputDir,
  Recipe,
  TomlFault,
} from "../domain/recipes.ts";
import { REPOS } from "../domain/repos.ts";
import type { RepoName } from "../domain/repos.ts";
import type {
  InstallEntry,
  InstallResult,
  InstallRow,
  RemoveResult,
  RemoveRow,
} from "../domain/results.ts";
import { DEFAULT_JOBS, LOCAL_READS } from "../domain/settings.ts";
import type { Styles } from "../domain/styles.ts";
import { TOOLS } from "../domain/tools.ts";
import { workspaceDir } from "../domain/workspace.ts";
import type { WorkspaceLookup } from "../domain/workspace.ts";
import { inOrder } from "../utils/in-order.ts";
import { mapInPool } from "../utils/pool.ts";

type Say = (line: (styles: Styles) => string) => void;

type Row = (line: (styles: Styles) => string) => void;

interface InstallInput {
  readonly beforeStep: () => Promise<void>;
  readonly repos: readonly RepoName[];
  readonly runner: Runner;
  readonly say: Say;
  readonly settings: { readonly jobs: number | null };
  readonly workspace: WorkspaceLookup;
}

interface Looked {
  readonly fingerprint: string;
  readonly planned: Planned;
  readonly recipe: Recipe;
}

interface Linked {
  readonly checkout: string;
  readonly fault: TomlFault | null;
  readonly installs: readonly Looked[];
  readonly repo: RepoName;
  readonly texts: CheckoutTexts;
}

const INSTALL = "install";

const REMOVE = "install --remove";

const STEPS = 2;

const readCheckouts = async (dir: string, repos: readonly RepoName[]) =>
  await mapInPool(
    repos.length === 0 ? REPOS : repos,
    LOCAL_READS,
    async (repo) => {
      const { checkout } = await readLink(dir, repo);

      return { checkout, repo };
    }
  );

const pickCheckouts = (
  found: readonly {
    readonly checkout: string | null;
    readonly repo: RepoName;
  }[],
  {
    named,
    say,
    variant,
    workspace,
  }: {
    readonly named: boolean;
    readonly say: Say;
    readonly variant: typeof INSTALL | typeof REMOVE;
    readonly workspace: string;
  }
) => {
  const linked = found.flatMap(({ checkout, repo }) =>
    checkout === null ? [] : [{ checkout, repo }]
  );

  const [first, ...rest] = found.flatMap(({ checkout, repo }) =>
    checkout === null ? [repo] : []
  );

  if (first === undefined) {
    return { linked, problems: [] };
  }

  if (named) {
    return {
      linked,
      problems: [
        {
          variant,
          workspace,
          code: "PACCA_NOT_SYNCED",
          reason: { kind: "some", repos: [first, ...rest] },
        },
      ] satisfies Problem[],
    };
  }

  if (linked.length === 0) {
    return {
      linked,
      problems: [
        {
          variant,
          workspace,
          code: "PACCA_NOT_SYNCED",
          reason: { kind: "never" },
        },
      ] satisfies Problem[],
    };
  }

  const missing = [first, ...rest];

  say((styles) =>
    noteLine(
      `${listOf(missing)} ${missing.length === 1 ? "has" : "have"} no checkout, so \`pacca ${variant}\` leaves ${missing.length === 1 ? "it" : "them"} out`,
      styles
    )
  );

  return { linked, problems: [] };
};

const lookAt = async ({
  checkout,
  repo,
}: {
  readonly checkout: string;
  readonly repo: RepoName;
}) => {
  const texts = await readCheckoutTexts(checkout);
  const { fault, recipes } = recipesOf(checkout, texts);

  const installs = await Promise.all(
    recipes.map(async (recipe) => {
      const fingerprint = fingerprintOf(fingerprintText(recipe, texts));
      const sight = await readOutput(checkout, recipe.dir);

      return {
        fingerprint,
        recipe,
        planned: plannedFor(recipe, outputStateOf(sight, fingerprint)),
      } satisfies Looked;
    })
  );

  return { checkout, fault, installs, repo, texts } satisfies Linked;
};

const dueIn = (linked: readonly Linked[]) =>
  linked.flatMap(({ checkout, installs, repo }) =>
    installs.flatMap((looked) =>
      looked.planned === "due"
        ? [{ ...looked, checkout, repo, tool: looked.recipe.tool }]
        : []
    )
  );

const planningProblems = async (
  linked: readonly Linked[],
  { cwd, runner }: { readonly cwd: string; readonly runner: Runner }
) => {
  const faults = linked.flatMap(({ checkout, fault, repo }) =>
    fault === null
      ? []
      : [
          {
            fault,
            repo,
            code: "PACCA_INVALID_PYPROJECT",
            file: path.join(checkout, "pyproject.toml"),
            variant: INSTALL,
          } satisfies Problem,
        ]
  );

  const due = dueIn(linked);

  if (due.length === 0) {
    return faults;
  }

  if ((await runner.find("git")) === null) {
    return [
      ...faults,
      {
        code: "PACCA_TOOL_MISSING",
        repos: [...new Set(due.map(({ repo }) => repo))],
        tool: "git",
        variant: INSTALL,
      } satisfies Problem,
    ];
  }

  const git = createGit(runner, { cwd, variant: INSTALL });

  const checked = await mapInPool(due, LOCAL_READS, async (each) => ({
    each,
    ignored: await settled(
      git.isIgnored(each.repo, each.checkout, `${each.recipe.dir}/`)
    ),
  }));

  return [
    ...faults,
    ...checked.flatMap<Problem>(({ each, ignored }) => {
      if ("problems" in ignored) {
        return ignored.problems;
      }

      return ignored.value
        ? []
        : [
            {
              checkout: each.checkout,
              code: "PACCA_NOT_IGNORED",
              dir: each.recipe.dir,
              repo: each.repo,
              variant: INSTALL,
            },
          ];
    }),
  ];
};

const noteNodeMajors = async (
  due: ReturnType<typeof dueIn>,
  linked: readonly Linked[],
  { cwd, runner, say }: Pick<InstallInput, "runner" | "say"> & { cwd: string }
) => {
  const uis = new Set(
    due.flatMap(({ recipe, repo }) => (recipe.kind === "node" ? [repo] : []))
  );

  if (uis.size === 0 || (await runner.find("node")) === null) {
    return;
  }

  const printed = await runner.run("node", ["--version"], {
    cwd,
    stderr: "keep",
    variant: INSTALL,
  });

  const host = printed.code === 0 ? nodeMajorOf(printed.stdout) : null;

  if (host === null) {
    return;
  }

  for (const { repo, texts } of linked) {
    const image = imageNodeMajor(texts);

    if (uis.has(repo) && image !== null && image !== host) {
      say((styles) => noteLine(nodeNote({ host, image, repo }), styles));
    }
  }
};

const entryOf = (looked: Looked, toolFound: boolean) => {
  const { kind, tool } = looked.recipe;

  if (looked.planned === "current") {
    return {
      kind,
      tool,
      ms: null,
      outcome: "current",
      reason: null,
    } satisfies InstallEntry;
  }

  if (looked.planned === "kept") {
    return {
      kind,
      tool,
      ms: null,
      outcome: "kept",
      reason: KEPT_REASON,
    } satisfies InstallEntry;
  }

  return toolFound
    ? null
    : ({
        kind,
        tool,
        ms: null,
        outcome: "toolMissing",
        reason: TOOLS[tool].missing,
      } satisfies InstallEntry);
};

const runRecipe = async (
  { beforeStep, runner }: Pick<InstallInput, "beforeStep" | "runner">,
  {
    checkout,
    fingerprint,
    recipe,
    repo,
  }: Looked & { readonly checkout: string; readonly repo: RepoName }
) => {
  const { dir, kind, steps, tool } = recipe;

  await beforeStep();

  const started = performance.now();

  await startOutput(checkout, dir, fingerprint);

  for (const { args, program } of steps) {
    // oxlint-disable-next-line no-await-in-loop -- a recipe's steps run one after another: uv installs into the .venv its first step makes
    const ran = await runner.run(program, args, {
      cwd: checkout,
      stdout: { kind: "progress" },
      variant: INSTALL,
    });

    if (ran.code !== 0) {
      const command = [program, ...args];
      const ending = { exit: ran.code, signal: ran.signal };

      runner.repeatTail(
        `${repo}: the last lines of \`${shellCommand(command)}\`:`,
        ran.tail
      );

      return {
        entry: {
          kind,
          tool,
          ms: null,
          outcome: "failed",
          reason: `\`${shellCommand(command)}\` ${endingOf(ending)}`,
        } satisfies InstallEntry,
        problem: {
          ...ending,
          command,
          kind,
          repo,
          code: "PACCA_INSTALL_FAILED",
          tail: ran.tail,
          variant: INSTALL,
        } satisfies Problem,
      };
    }
  }

  await finishOutput(checkout, dir, fingerprint);

  return {
    entry: {
      kind,
      tool,
      ms: Math.round(performance.now() - started),
      outcome: "installed",
      reason: null,
    } satisfies InstallEntry,
    problem: null,
  };
};

/**
 * Installs each chosen checkout's Node and Python packages. It first looks at
 * every checkout, 8 at a time, and stops on every reason it cannot go ahead.
 * Then it runs the due installs `--jobs` at a time, and hands each
 * repository's row to `row` once it and every repository before it are done.
 * A failed install or a missing tool fails its repository, and the rest still
 * install.
 */
export const install = async (input: InstallInput, row: Row) => {
  const dir = workspaceDir(input.workspace);
  const { cwd } = input.workspace;

  input.say((styles) =>
    stepHeader(
      { count: STEPS, index: 1, title: "Looking at the checkouts" },
      styles
    )
  );

  const picked = pickCheckouts(await readCheckouts(dir, input.repos), {
    named: input.repos.length > 0,
    say: input.say,
    variant: INSTALL,
    workspace: dir,
  });

  const linked = await mapInPool(picked.linked, LOCAL_READS, lookAt);

  const [first, ...rest] = [
    ...picked.problems,
    ...(await planningProblems(linked, { cwd, runner: input.runner })),
  ];

  if (first !== undefined) {
    throw new PaccaError([first, ...rest]);
  }

  const due = dueIn(linked);

  const found = new Map(
    await Promise.all(
      [...new Set(due.map(({ tool }) => tool))].map(
        async (tool) =>
          [tool, (await input.runner.find(tool)) !== null] as const
      )
    )
  );

  const toolFound = (tool: Recipe["tool"]) => found.get(tool) === true;

  await noteNodeMajors(due, linked, { ...input, cwd });

  const jobs = input.settings.jobs ?? DEFAULT_JOBS.install;

  input.say((styles) =>
    stepHeader(
      {
        count: STEPS,
        index: 2,
        title: `Installing packages, ${plural(jobs, "install", "installs")} at a time`,
      },
      styles
    )
  );

  const width = Math.max(...linked.map(({ repo }) => repo.length));
  const rows: InstallRow[] = [];

  const done = inOrder<InstallRow>(linked.length, (each) => {
    rows.push(each);
    row((styles) => installRowLine(each, width, styles));
  });

  const entries: (InstallEntry | null)[][] = linked.map(({ installs }) =>
    installs.map((looked) => entryOf(looked, toolFound(looked.recipe.tool)))
  );

  const finishRepo = (index: number) => {
    const known = entries[index] ?? [];
    const repo = linked[index]?.repo;

    if (repo !== undefined && known.every((entry) => entry !== null)) {
      done(index, { repo, installs: known });
    }
  };

  for (const index of linked.keys()) {
    finishRepo(index);
  }

  const toRun = linked.flatMap(({ checkout, installs, repo }, index) =>
    installs.flatMap((looked, slot) =>
      entries[index]?.[slot] === null
        ? [{ index, slot, looked: { ...looked, checkout, repo } }]
        : []
    )
  );

  const ran = await mapInPool(toRun, jobs, async ({ index, looked, slot }) => {
    const outcome = await runRecipe(input, looked);
    const known = entries[index];

    if (known !== undefined) {
      known[slot] = outcome.entry;
    }

    finishRepo(index);

    return { index, problem: outcome.problem };
  });

  const failures = ran
    .toSorted((left, right) => left.index - right.index)
    .flatMap(({ problem }) => (problem === null ? [] : [problem]));

  const missing = [...missingTools(due, (tool) => !toolFound(tool))].map(
    ([tool, repos]) =>
      ({
        repos,
        tool,
        code: "PACCA_TOOL_MISSING",
        variant: INSTALL,
      }) satisfies Problem
  );

  return {
    problems: [...failures, ...missing],
    value: { repos: rows } satisfies InstallResult,
  };
};

/**
 * Removes `node_modules/` and `.venv/` from each chosen checkout where a stamp
 * shows that pacca made them, and leaves any other one alone.
 */
export const removeInstalls = async (input: InstallInput, row: Row) => {
  const dir = workspaceDir(input.workspace);

  input.say((styles) =>
    stepHeader(
      { count: 1, index: 1, title: "Removing what install made" },
      styles
    )
  );

  const picked = pickCheckouts(await readCheckouts(dir, input.repos), {
    named: input.repos.length > 0,
    say: input.say,
    variant: REMOVE,
    workspace: dir,
  });

  const [first, ...rest] = picked.problems;

  if (first !== undefined) {
    throw new PaccaError([first, ...rest]);
  }

  const width = Math.max(...picked.linked.map(({ repo }) => repo.length));
  const rows: RemoveRow[] = [];

  for (const { checkout, repo } of picked.linked) {
    const removed: OutputDir[] = [];
    const kept: OutputDir[] = [];

    for (const output of OUTPUT_DIRS) {
      // oxlint-disable-next-line no-await-in-loop -- one repository at a time, in table order, so that each row goes out once its repository is done
      const sight = await readOutput(checkout, output);

      if (sight.kind === "present" && sight.stamp === null) {
        kept.push(output);
      } else if (sight.kind === "present") {
        // oxlint-disable-next-line no-await-in-loop -- no removal starts after a stop
        await input.beforeStep();
        // oxlint-disable-next-line no-await-in-loop -- one directory at a time
        await removeOutput(checkout, output);
        removed.push(output);
      }
    }

    const done = { kept, removed, repo } satisfies RemoveRow;

    rows.push(done);
    row((styles) => removeRowLine(done, width, styles));
  }

  return { problems: [], value: { repos: rows } satisfies RemoveResult };
};
