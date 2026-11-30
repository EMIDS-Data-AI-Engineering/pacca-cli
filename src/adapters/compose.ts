import { realpath } from "node:fs/promises";
import path from "node:path";

import type { Variant } from "../domain/commands.ts";
import type { ComposeRequest } from "../domain/compose-args.ts";
import type { RepoPlace } from "../domain/compose-check.ts";
import { parseRows } from "../domain/health.ts";
import { logsArgs } from "../domain/logs.ts";
import type { LogsCall } from "../domain/logs.ts";
import { PaccaError } from "../domain/problems.ts";
import type { ComposeReason, Problem } from "../domain/problems.ts";
import { checkoutVariables } from "../domain/repos.ts";
import { SESSION_KEY_FILES } from "../domain/session-key.ts";
import { parseStack, parseVariables } from "../domain/stack.ts";
import type { Checkouts } from "../domain/stack.ts";
import { composePlugin, daemonAnswers } from "./docker.ts";
import { statOf, unlessGone } from "./files.ts";
import { readLinks } from "./links.ts";
import type { Runner } from "./run.ts";

const COMPOSE_FILE = "docker-compose.yml";

type Ran = Awaited<ReturnType<Runner["run"]>>;

const realOrGiven = async (dir: string) =>
  (await unlessGone(realpath(dir))) ?? dir;

export const openStack = async ({
  project,
  runner,
  variant,
  workspace,
}: {
  readonly project: string;
  readonly runner: Runner;
  readonly variant: Variant;
  readonly workspace: string;
}) => {
  const unreadable = (reason: ComposeReason) =>
    new PaccaError([{ reason, variant, code: "PACCA_COMPOSE_UNREADABLE" }]);

  const links = await readLinks(workspace);

  const plane =
    links.find(({ repo }) => repo === "pacca-control-plane")?.checkout ?? null;

  if (plane === null) {
    throw unreadable({ kind: "no-checkout" });
  }

  const file = path.join(plane, COMPOSE_FILE);
  const stats = await statOf(file);

  if (stats?.isFile() !== true) {
    throw unreadable({ file, kind: "missing" });
  }

  const at = { variant, cwd: plane };
  const variables = checkoutVariables(links);
  const env = { ...variables, COMPOSE_PROJECT_NAME: project };
  const stackArgs = ["compose", "-p", project, "-f", file];

  const compose = async (
    args: readonly string[],
    {
      forward,
      ownsTerminal = false,
    }: {
      readonly forward?: ((text: string) => void) | undefined;
      readonly ownsTerminal?: boolean;
    } = {}
  ) =>
    await runner.run("docker", [...stackArgs, ...args], {
      ...at,
      env,
      ownsTerminal,
      stdout:
        forward === undefined
          ? { kind: "keep" }
          : { kind: "forward", to: forward },
    });

  const diagnosed = async (
    { tail }: Ran,
    needs: "daemon" | "plugin",
    own: Problem
  ) => {
    runner.showTail(tail);

    const plugin = await composePlugin(runner, at);

    if (plugin?.usable !== true) {
      return new PaccaError([
        {
          variant,
          code: "PACCA_TOOL_MISSING",
          repos: [],
          tool: "docker compose",
        },
      ]);
    }

    if (needs === "daemon" && !(await daemonAnswers(runner, at))) {
      return new PaccaError([{ variant, code: "PACCA_DOCKER_DAEMON_DOWN" }]);
    }

    return new PaccaError([own]);
  };

  const refused = async (ran: Ran) =>
    await diagnosed(ran, "plugin", {
      variant,
      code: "PACCA_COMPOSE_UNREADABLE",
      reason: {
        file,
        exit: ran.code,
        kind: "refused",
        signal: ran.signal,
      },
    });

  const failed = async (args: readonly string[], ran: Ran) =>
    await diagnosed(ran, "daemon", {
      args,
      variant,
      code: "PACCA_COMPOSE_FAILED",
      exit: ran.code,
      signal: ran.signal,
      tail: ran.tail,
    });

  const step = async (
    args: readonly string[],
    override: string | null = null
  ) =>
    await runner.run(
      "docker",
      [...stackArgs, ...(override === null ? [] : ["-f", override]), ...args],
      { ...at, env, stdout: { kind: "progress" } }
    );

  return {
    file,
    plane,
    step,
    variables,
    attached: async (request: ComposeRequest, override: string | null) => {
      const status = await runner.attach(
        "docker",
        [
          ...stackArgs,
          ...(override === null ? [] : ["-f", override]),
          ...request.args,
        ],
        { ...at, env }
      );

      const daemonDown =
        status !== 0 &&
        request.needsDaemon &&
        !(await daemonAnswers(runner, at));

      return {
        status,
        problems: daemonDown
          ? [{ variant, code: "PACCA_DOCKER_DAEMON_DOWN" } satisfies Problem]
          : [],
      };
    },
    checkouts: new Map(
      links.flatMap(({ checkout, repo }) =>
        checkout === null ? [] : [[checkout, repo] as const]
      )
    ) satisfies Checkouts,
    config: async () => {
      const ran = await compose([
        "config",
        "--format",
        "json",
        "--no-env-resolution",
      ]);

      if (ran.code !== 0) {
        throw await refused(ran);
      }

      const parsed = parseStack(ran.stdout);

      if (!parsed.ok) {
        throw unreadable({ ...parsed.reason, file });
      }

      const services = await Promise.all(
        parsed.stack.services.map(async (service) => ({
          ...service,
          context:
            service.context === null
              ? null
              : await realOrGiven(service.context),
          mounts: await Promise.all(service.mounts.map(realOrGiven)),
        }))
      );

      return { services, volumes: parsed.stack.volumes };
    },
    places: async () =>
      await Promise.all(
        links.map(
          async ({ checkout, repo }) =>
            ({
              checkout,
              repo,
              dir: await realOrGiven(path.join(workspace, repo)),
            }) satisfies RepoPlace
        )
      ),
    stepOrFail: async (args: readonly string[]) => {
      const ran = await step(args);

      if (ran.code !== 0) {
        throw await failed(args, ran);
      }
    },
    variableNames: async () => {
      const ran = await compose([
        "config",
        "--variables",
        "--format",
        "json",
        "--no-env-resolution",
      ]);

      if (ran.code !== 0) {
        throw await refused(ran);
      }

      const parsed = parseVariables(ran.stdout);

      if (!parsed.ok) {
        throw unreadable({ ...parsed.reason, file });
      }

      return parsed.names;
    },
    logs: async (call: LogsCall, forward?: (text: string) => void) => {
      const args = logsArgs(call);

      const ran = await compose(args, {
        forward,
        ownsTerminal: call.follow,
      });

      if (ran.code !== 0) {
        throw await failed(args, ran);
      }

      return ran.stdout;
    },
    sessionKeys: async () =>
      await Promise.all(
        SESSION_KEY_FILES.map(async (name) => {
          const key = path.join(plane, name);

          const found = await statOf(key);

          return { exists: found?.isFile() === true, path: key };
        })
      ),
    ps: async () => {
      const args = ["ps", "--all", "--format", "json"];
      const ran = await compose(args);

      if (ran.code !== 0) {
        throw await failed(args, ran);
      }

      return parseRows(ran.stdout);
    },
  };
};

export type ComposeStack = Awaited<ReturnType<typeof openStack>>;
