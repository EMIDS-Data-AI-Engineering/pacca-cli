import type { Variant } from "../domain/commands.ts";
import type { Runner } from "./run.ts";

interface At {
  readonly cwd: string;
  readonly variant: Variant;
}

const asking = (at: At) => ({ ...at, stderr: "keep" }) as const;

const COMPOSE_VERSION = /\bv?(?<version>(?<major>\d+)\.\d+\.\d+\S*)/u;

export const OLDEST_COMPOSE = 2;

export const composePlugin = async (runner: Runner, at: At) => {
  const { code, stdout } = await runner.run(
    "docker",
    ["compose", "version"],
    asking(at)
  );

  const groups = code === 0 ? COMPOSE_VERSION.exec(stdout)?.groups : undefined;

  if (groups?.version === undefined || groups.major === undefined) {
    return null;
  }

  return {
    usable: Number(groups.major) >= OLDEST_COMPOSE,
    version: groups.version,
  };
};

export const daemonAnswers = async (runner: Runner, at: At) => {
  const { code } = await runner.run("docker", ["info"], asking(at));

  return code === 0;
};

export const serverVersion = async (runner: Runner, at: At) => {
  const { code, stdout } = await runner.run(
    "docker",
    ["version", "--format", "{{.Server.Version}}"],
    asking(at)
  );

  const version = stdout.trim();

  return code === 0 && version !== "" ? version : null;
};

export const readDocker = async (runner: Runner, at: At) => {
  const found = await runner.find("docker");

  if (found === null) {
    return { found } as const;
  }

  const [plugin, daemon, server] = await Promise.all([
    composePlugin(runner, at),
    daemonAnswers(runner, at),
    serverVersion(runner, at),
  ]);

  return { daemon, found, plugin, server } as const;
};
