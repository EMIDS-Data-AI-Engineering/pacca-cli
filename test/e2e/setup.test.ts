import { spawnSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  realpathSync,
  statSync,
  writeFileSync,
} from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vite-plus/test";
import { z } from "zod";

import {
  binWith,
  MAIN,
  makeWorkspaceSandbox,
  pacca,
  problemText,
  processOptions,
  writeConfig,
} from "../support/helpers.ts";
import type { Sandbox } from "../support/helpers.ts";
import { FIXTURE_BIN } from "../support/programs.ts";

const ENTRY = realpathSync(MAIN);

const HEADER = "==> Saving the workspace and writing the launcher\n";

const REMOVING = "==> Removing the launcher and the config file\n";

const binOf = ({ home }: Sandbox) => path.join(home, ".local", "bin");

const launcherOf = (sandbox: Sandbox) => path.join(binOf(sandbox), "pacca");

const done = (text: string) => `✓ ${text}\n`;

const note = (text: string) => `! ${text}\n`;

const saved = ({ configFile }: Sandbox) =>
  done(`saved the config file '${configFile}'`);

const wrote = (sandbox: Sandbox) =>
  done(
    `wrote the launcher '${launcherOf(sandbox)}', which runs '${ENTRY}' with the node on PATH`
  );

const offPath = (sandbox: Sandbox) =>
  note(
    `'${binOf(sandbox)}' is not on PATH; add it to PATH to run \`pacca\` from any directory`
  );

const onPath = (sandbox: Sandbox) => ({
  PATH: [binOf(sandbox), FIXTURE_BIN, process.env.PATH ?? ""].join(
    path.delimiter
  ),
});

const configOf = ({ configFile }: Sandbox) => {
  const config: unknown = JSON.parse(readFileSync(configFile, "utf-8"));

  return config;
};

const modeOf = (file: string) => statSync(file).mode.toString(8).slice(-3);

const FOREIGN = "#!/bin/sh\necho mine\n";

const NODE_FIX =
  "install Node 26 or later (https://nodejs.org/en/download) and put it first on PATH, then run the pacca command again";

const Checks = z.object({
  result: z.object({
    checks: z.array(
      z.object({ id: z.string(), status: z.string(), summary: z.string() })
    ),
  }),
});

const launch = (
  sandbox: Sandbox,
  args: readonly string[],
  searchPath: string
) => {
  const { env } = processOptions({ sandbox });

  return spawnSync(launcherOf(sandbox), args, {
    cwd: sandbox.root,
    encoding: "utf-8",
    env: { ...env, PATH: searchPath },
  });
};

const setUp = (sandbox: Sandbox, args: readonly string[] = []) => {
  expect(pacca(["--quiet", "setup", ...args], { sandbox }).status).toBe(0);
};

describe("pacca setup", () => {
  it("saves the workspace and writes a launcher that runs pacca from any directory", () => {
    const sandbox = makeWorkspaceSandbox();
    const run = pacca(["setup"], { sandbox });

    const launched = launch(
      sandbox,
      ["--json", "doctor"],
      [binOf(sandbox), path.dirname(process.execPath), FIXTURE_BIN].join(
        path.delimiter
      )
    );

    const summaries = Object.fromEntries(
      Checks.parse(JSON.parse(launched.stdout))
        .result.checks.filter(({ id }) =>
          ["launcher", "workspace"].includes(id)
        )
        .map(({ id, summary }) => [id, summary])
    );

    expect({
      run,
      summaries,
      config: configOf(sandbox),
      mode: modeOf(launcherOf(sandbox)),
    }).toStrictEqual({
      config: { workspace: sandbox.cwd },
      mode: "755",
      run: {
        status: 0,
        stderr: HEADER + saved(sandbox) + wrote(sandbox) + offPath(sandbox),
        stdout: `Saved the workspace ${sandbox.cwd}.\nThe launcher ${launcherOf(sandbox)} runs pacca from any directory once its directory is on PATH.\n`,
      },
      summaries: {
        launcher: `the launcher '${launcherOf(sandbox)}' runs this pacca with node ${process.version} at '${path.join(path.dirname(process.execPath), "node")}', and '${binOf(sandbox)}' is on PATH`,
        workspace: `'${sandbox.cwd}', from the saved config, is a workspace, but no repository has a checkout, so it was never synced`,
      },
    });
  });

  it("changes only what is given when run again, and says nothing about PATH when PATH has the directory", () => {
    const sandbox = makeWorkspaceSandbox();

    setUp(sandbox, ["--branch", "feat"]);

    const run = pacca(["setup", "--fallback", "main"], {
      sandbox,
      env: onPath(sandbox),
    });

    expect({ run, config: configOf(sandbox) }).toStrictEqual({
      config: { branch: "feat", fallback: "main", workspace: sandbox.cwd },
      run: {
        status: 0,
        stderr: HEADER + saved(sandbox) + wrote(sandbox),
        stdout: `Saved the workspace ${sandbox.cwd}, the branch feat, and the fallback main.\nThe launcher ${launcherOf(sandbox)} runs pacca from any directory.\n`,
      },
    });
  });

  it("saves what flags give, not what variables give", () => {
    const sandbox = makeWorkspaceSandbox();

    setUp(sandbox, ["--branch", "feat"]);

    const run = pacca(["--quiet", "setup"], {
      sandbox,
      env: { PACCA_BRANCH: "other", PACCA_FALLBACK_BRANCH: "trunk" },
    });

    expect({ config: configOf(sandbox), status: run.status }).toStrictEqual({
      config: { branch: "feat", workspace: sandbox.cwd },
      status: 0,
    });
  });

  it("gives what it saved and wrote as JSON", () => {
    const sandbox = makeWorkspaceSandbox();
    const run = pacca(["--json", "setup", "--branch", "feat"], { sandbox });
    const envelope: unknown = JSON.parse(run.stdout);

    expect({ envelope, status: run.status }).toStrictEqual({
      envelope: {
        command: "setup",
        ok: true,
        result: {
          binOnPath: false,
          branch: "feat",
          configFile: sandbox.configFile,
          fallback: null,
          launcher: launcherOf(sandbox),
          workspace: sandbox.cwd,
        },
        schemaVersion: 1,
      },
      status: 0,
    });
  });

  it("leaves a launcher someone else put there alone, and saves nothing", () => {
    const sandbox = makeWorkspaceSandbox();
    const launcher = launcherOf(sandbox);

    mkdirSync(binOf(sandbox), { recursive: true });
    writeFileSync(launcher, FOREIGN);

    expect({
      run: pacca(["setup"], { sandbox }),
      config: existsSync(sandbox.configFile),
      launcher: readFileSync(launcher, "utf-8"),
    }).toStrictEqual({
      config: false,
      launcher: FOREIGN,
      run: {
        status: 1,
        stderr:
          HEADER +
          problemText(
            "PACCA_LAUNCHER_NOT_PACCAS",
            `'${launcher}' is not a launcher \`pacca setup\` made, so setup leaves it alone and saves nothing`,
            `move '${launcher}' aside, then run \`pacca setup\` again`
          ),
        stdout: "",
      },
    });
  });

  it("replaces an invalid config file, and says that it did", () => {
    const sandbox = makeWorkspaceSandbox();

    writeConfig(
      sandbox.configFile,
      JSON.stringify({ branch: "a..b", workspace: "relative" })
    );

    const run = pacca(["setup"], { sandbox, env: onPath(sandbox) });

    expect({ run, config: configOf(sandbox) }).toStrictEqual({
      config: { workspace: sandbox.cwd },
      run: {
        status: 0,
        stderr:
          HEADER +
          done(`replaced the invalid config file '${sandbox.configFile}'`) +
          wrote(sandbox),
        stdout: `Saved the workspace ${sandbox.cwd}.\nThe launcher ${launcherOf(sandbox)} runs pacca from any directory.\n`,
      },
    });
  });
});

describe("the launcher", () => {
  it("says that node is missing when PATH has no node, and prints nothing on stdout even with --json", () => {
    const sandbox = makeWorkspaceSandbox();

    setUp(sandbox);

    expect(
      launch(sandbox, ["--json", "status"], binWith(sandbox, {}))
    ).toMatchObject({
      status: 1,
      stderr: problemText(
        "PACCA_NODE_UNUSABLE",
        "node is not on PATH, and pacca needs Node 26 or later",
        NODE_FIX
      ),
      stdout: "",
    });
  });

  it("says which version the node on PATH is when it is older than 26", () => {
    const sandbox = makeWorkspaceSandbox();

    setUp(sandbox);

    const bin = binWith(sandbox, { node: 'echo "v22.12.0"' });

    expect(launch(sandbox, ["status"], bin)).toMatchObject({
      status: 1,
      stderr: problemText(
        "PACCA_NODE_UNUSABLE",
        "the node on PATH is version 'v22.12.0', and pacca needs Node 26 or later",
        NODE_FIX
      ),
      stdout: "",
    });
  });

  it("runs pacca with its arguments, from any directory", () => {
    const sandbox = makeWorkspaceSandbox();

    setUp(sandbox);

    expect(
      launch(sandbox, ["--version"], path.dirname(process.execPath))
    ).toMatchObject({
      status: 0,
      stderr: "",
      stdout: pacca(["--version"]).stdout,
    });
  });
});

describe("pacca setup --remove", () => {
  it("takes away the launcher, the config file, and the config's directory, and only those", () => {
    const sandbox = makeWorkspaceSandbox();

    setUp(sandbox);
    writeFileSync(path.join(binOf(sandbox), "other"), "");
    writeFileSync(path.join(sandbox.configHome, "other.json"), "{}\n");

    const configDir = path.dirname(sandbox.configFile);
    const run = pacca(["setup", "--remove"], { sandbox });

    expect({
      run,
      bin: readdirSync(binOf(sandbox)),
      configHome: readdirSync(sandbox.configHome),
    }).toStrictEqual({
      bin: ["other"],
      configHome: ["other.json"],
      run: {
        status: 0,
        stderr: REMOVING,
        stdout: `Removed ${launcherOf(sandbox)}, ${sandbox.configFile}, and ${configDir}.\n`,
      },
    });
  });

  it("keeps the config's directory when something else is in it, and gives what it removed as JSON", () => {
    const sandbox = makeWorkspaceSandbox();

    setUp(sandbox);

    const other = path.join(path.dirname(sandbox.configFile), "other.json");

    writeFileSync(other, "{}\n");

    const run = pacca(["--json", "setup", "--remove"], { sandbox });
    const envelope: unknown = JSON.parse(run.stdout);

    expect({ envelope, kept: existsSync(other) }).toStrictEqual({
      envelope: {
        command: "setup",
        ok: true,
        result: {
          kept: [],
          removed: [launcherOf(sandbox), sandbox.configFile],
        },
        schemaVersion: 1,
      },
      kept: true,
    });
  });

  it("keeps a launcher someone else put there, and says so", () => {
    const sandbox = makeWorkspaceSandbox();
    const launcher = launcherOf(sandbox);

    setUp(sandbox);
    writeFileSync(launcher, FOREIGN);

    expect({
      run: pacca(["setup", "--remove"], { sandbox }),
      launcher: readFileSync(launcher, "utf-8"),
    }).toStrictEqual({
      launcher: FOREIGN,
      run: {
        status: 0,
        stderr:
          REMOVING +
          note(
            `'${launcher}' is not a launcher \`pacca setup\` made, so it stays`
          ),
        stdout: `Removed ${sandbox.configFile} and ${path.dirname(sandbox.configFile)}.\nKept ${launcher}, which pacca did not make.\n`,
      },
    });
  });

  it("says when there was nothing to remove, and runs outside a workspace", () => {
    const sandbox = makeWorkspaceSandbox();

    expect(
      pacca(["setup", "--remove"], { sandbox, cwd: sandbox.home })
    ).toStrictEqual({
      status: 0,
      stderr: REMOVING,
      stdout: "There was nothing to remove.\n",
    });
  });
});
