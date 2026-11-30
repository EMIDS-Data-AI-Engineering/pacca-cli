import {
  mkdirSync,
  mkdtempSync,
  readlinkSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import { describe, expect, it, onTestFinished } from "vite-plus/test";

import type { Runner } from "../adapters/run.ts";
import { BranchSchema } from "../domain/branch.ts";
import { link } from "./link.ts";

const REPO = "pacca-cortex-api";

const makeWorkspace = () => {
  const workspace = realpathSync(
    mkdtempSync(path.join(tmpdir(), "pacca-link-"))
  );

  onTestFinished(() => {
    rmSync(workspace, { force: true, recursive: true });
  });

  const repoDir = path.join(workspace, REPO);
  const local = path.join(repoDir, "local");
  const checkouts = path.join(workspace, ".pacca", "checkouts");

  mkdirSync(local, { recursive: true });
  mkdirSync(checkouts, { recursive: true });
  writeFileSync(path.join(repoDir, ".git"), "gitdir: ./.bare\n");
  symlinkSync("../../pacca-cortex-api/dev", path.join(checkouts, REPO));

  return { local, repoDir, workspace, file: path.join(checkouts, REPO) };
};

const gitOfBareLayoutOnLocal = (repoDir: string, local: string) => {
  const answers = new Map([
    ["rev-parse --is-bare-repository", "true\n"],
    [
      "worktree list --porcelain -z",
      `worktree ${repoDir}/.bare\0bare\0\0worktree ${local}\0HEAD ${"a".repeat(40)}\0branch refs/heads/local\0\0`,
    ],
    [
      "for-each-ref --format=%(refname) refs/heads/local refs/remotes/origin/local",
      "refs/heads/local\nrefs/remotes/origin/local\n",
    ],
    ["rev-parse --show-toplevel", `${local}\n`],
  ]);

  const runner: Runner = {
    attach: async () =>
      await Promise.reject(new Error("link attaches nothing")),
    find: async () => await Promise.resolve(null),
    run: async (_program, args) => {
      const stdout = answers.get(args.slice(2).join(" "));

      if (stdout === undefined) {
        throw new Error(`no answer for git ${args.join(" ")}`);
      }

      return await Promise.resolve({
        stdout,
        code: 0,
        signal: null,
        tail: [],
      });
    },
    repeatTail: () => {},
    runFile: async () => await Promise.reject(new Error("link runs no script")),
    showTail: () => {},
  };

  return runner;
};

const inputOf = (
  { local, repoDir, workspace }: ReturnType<typeof makeWorkspace>,
  beforeStep: () => Promise<void>
) => ({
  beforeStep,
  config: { saved: {} },
  pid: 4242,
  repos: [REPO] as const,
  request: { branch: BranchSchema.parse("local") },
  runner: gitOfBareLayoutOnLocal(repoDir, local),
  say: () => {},
  workspace: {
    chosen: { dir: workspace, from: "enclosing", state: "workspace" },
    cwd: workspace,
  } as const,
});

describe(link, () => {
  it("swaps the link once the step may start", async () => {
    const made = makeWorkspace();

    await link(
      inputOf(made, async () => {
        await Promise.resolve();
      })
    );

    expect(readlinkSync(made.file)).toBe("../../pacca-cortex-api/local");
  });

  it("asks whether the step may start before it swaps the link, so that a stop leaves the link as it was", async () => {
    const made = makeWorkspace();
    const stopped = new Error("stopped");

    await expect(
      link(
        inputOf(made, async () => {
          await Promise.reject(stopped);
        })
      )
    ).rejects.toBe(stopped);

    expect(readlinkSync(made.file)).toBe("../../pacca-cortex-api/dev");
  });
});
