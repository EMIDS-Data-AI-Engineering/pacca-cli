import type { Variant } from "../domain/commands.ts";
import { nodeMajorOf } from "../domain/recipes.ts";
import type { Runner } from "./run.ts";

/**
 * Where node is on PATH, and the major version `node --version` reports, or
 * null for a version it did not report. Its stderr is kept, not shown.
 */
export const readNodeMajor = async (
  runner: Runner,
  { cwd, variant }: { readonly cwd: string; readonly variant: Variant }
) => {
  const found = await runner.find("node");

  if (found === null) {
    return { found, major: null };
  }

  const { code, stdout } = await runner.run("node", ["--version"], {
    cwd,
    variant,
    stderr: "keep",
  });

  return { found, major: code === 0 ? nodeMajorOf(stdout) : null };
};
