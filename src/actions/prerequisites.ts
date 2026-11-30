import { readDocker } from "../adapters/docker.ts";
import type { Runner } from "../adapters/run.ts";
import type { Variant } from "../domain/commands.ts";
import { doneLine } from "../domain/lines.ts";
import { PaccaError } from "../domain/problems.ts";
import type { Problem } from "../domain/problems.ts";
import type { Styles } from "../domain/styles.ts";

/**
 * Stops the run unless docker is on PATH, its daemon answers, and its compose
 * plugin is version 2 or later, then says which versions it found. A server
 * version docker does not give is left out of the line.
 */
export const checkDocker = async ({
  cwd,
  runner,
  say,
  variant,
}: {
  readonly cwd: string;
  readonly runner: Runner;
  readonly say: (line: (styles: Styles) => string) => void;
  readonly variant: Variant;
}) => {
  const docker = await readDocker(runner, { cwd, variant });

  if (docker.found === null) {
    throw new PaccaError([
      { variant, code: "PACCA_TOOL_MISSING", repos: [], tool: "docker" },
    ]);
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

    throw new PaccaError(daemon ? [missing] : [missing, down]);
  }

  if (!daemon) {
    throw new PaccaError([down]);
  }

  const found = [
    server === null ? "docker" : `docker ${server}`,
    `docker compose ${plugin.version}`,
  ];

  say((styles) => doneLine(found.join(", "), styles));
};
