import { readDocker } from "../adapters/docker.ts";
import { readGitVersion } from "../adapters/git.ts";
import type { Runner } from "../adapters/run.ts";
import type { Variant } from "../domain/commands.ts";
import { doneLine } from "../domain/lines.ts";
import { PaccaError } from "../domain/problems.ts";
import type { Problem } from "../domain/problems.ts";
import type { Styles } from "../domain/styles.ts";

interface Prerequisite {
  readonly found: readonly string[];
  readonly problems: readonly Problem[];
}

interface At {
  readonly cwd: string;
  readonly runner: Runner;
  readonly variant: Variant;
}

const gitFound = async ({ cwd, runner, variant }: At) => {
  const { found, version } = await readGitVersion(runner, { cwd, variant });

  if (found === null) {
    return {
      found: [],
      problems: [
        { variant, code: "PACCA_TOOL_MISSING", repos: [], tool: "git" },
      ],
    } satisfies Prerequisite;
  }

  return {
    found: [version === null ? "git" : `git ${version}`],
    problems: [],
  } satisfies Prerequisite;
};

const dockerFound = async ({ cwd, runner, variant }: At) => {
  const docker = await readDocker(runner, { cwd, variant });

  if (docker.found === null) {
    return {
      found: [],
      problems: [
        { variant, code: "PACCA_TOOL_MISSING", repos: [], tool: "docker" },
      ],
    } satisfies Prerequisite;
  }

  const { daemon, plugin, server } = docker;

  const down = { variant, code: "PACCA_DOCKER_DAEMON_DOWN" } satisfies Problem;

  if (plugin?.usable !== true) {
    const missing = {
      variant,
      code: "PACCA_TOOL_MISSING",
      repos: [],
      tool: "docker compose",
    } satisfies Problem;

    return {
      found: [],
      problems: daemon ? [missing] : [missing, down],
    } satisfies Prerequisite;
  }

  if (!daemon) {
    return { found: [], problems: [down] } satisfies Prerequisite;
  }

  return {
    found: [
      server === null ? "docker" : `docker ${server}`,
      `docker compose ${plugin.version}`,
    ],
    problems: [],
  } satisfies Prerequisite;
};

const CHECKS = { docker: dockerFound, git: gitFound } as const;

export type PrerequisiteTool = keyof typeof CHECKS;

/**
 * Stops the run unless every tool given is there: git on PATH, or docker on
 * PATH with a daemon that answers and a compose plugin of version 2 or later.
 * Every missing tool is reported together. Otherwise says the versions found
 * on one line, leaving out a version the tool does not give.
 */
export const checkPrerequisites = async ({
  say,
  tools,
  ...at
}: At & {
  readonly say: (line: (styles: Styles) => string) => void;
  readonly tools: readonly PrerequisiteTool[];
}) => {
  const checked = await Promise.all(
    tools.map(async (tool) => await CHECKS[tool](at))
  );

  const [first, ...rest] = checked.flatMap<Problem>(({ problems }) => problems);

  if (first !== undefined) {
    throw new PaccaError([first, ...rest]);
  }

  say((styles) =>
    doneLine(checked.flatMap(({ found }) => found).join(", "), styles)
  );
};
