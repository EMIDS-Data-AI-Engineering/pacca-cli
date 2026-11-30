import type { Variant } from "../domain/commands.ts";
import { nodeMajorOf } from "../domain/recipes.ts";
import type { Runner } from "./run.ts";

/**
 * Where node is on PATH, the version `node --version` prints, and its major,
 * each null when node is missing or prints no version. Its stderr is kept, not
 * shown.
 */
export const readNodeVersion = async (
  runner: Runner,
  { cwd, variant }: { readonly cwd: string; readonly variant: Variant }
) => {
  const found = await runner.find("node");

  if (found === null) {
    return { found, major: null, version: null };
  }

  const { code, stdout } = await runner.run("node", ["--version"], {
    cwd,
    variant,
    stderr: "keep",
  });

  const major = code === 0 ? nodeMajorOf(stdout) : null;

  return { found, major, version: major === null ? null : stdout.trim() };
};
