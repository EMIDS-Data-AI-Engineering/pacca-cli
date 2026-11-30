import type { Variant } from "../domain/commands.ts";
import type { Runner } from "./run.ts";

interface At {
  readonly cwd: string;
  readonly variant: Variant;
}

const asking = (at: At) => ({ ...at, stderr: "keep" }) as const;

const COMPOSE_VERSION = /\bv?(?<version>(?<major>\d+)\.\d+\.\d+\S*)/u;

const OLDEST_COMPOSE = 2;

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
