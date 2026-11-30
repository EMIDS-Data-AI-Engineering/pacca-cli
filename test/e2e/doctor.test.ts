import { mkdirSync, rmSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vite-plus/test";

import {
  makeCheckouts,
  makeSandbox,
  makeWorkspaceSandbox,
  pacca,
  problemText,
  REPO_NAMES,
  writeConfig,
} from "../support/helpers.ts";
import type { Sandbox } from "../support/helpers.ts";

const UNDER = " ".repeat(13);

const SETTINGS_OK = "every variable is valid, and nothing is saved";

const DOCTOR_FIX =
  "follow each failed check's fix, then run `pacca doctor` again";

const NO_WORKSPACE_FIX =
  "name a workspace with -C <dir>, or run `pacca setup` inside one to save it";

const NEVER_SYNCED =
  "is a workspace, but no repository has a checkout, so it was never synced";

const text = (...lines: readonly string[]) => [...lines, ""].join("\n");

const configMissing = ({ configFile }: Sandbox) =>
  `the config file '${configFile}' does not exist, so nothing is saved`;

const enclosing = ({ cwd }: Sandbox) =>
  `'${cwd}', from the current directory or above,`;

const syncedWorkspace = () => {
  const sandbox = makeWorkspaceSandbox();

  makeCheckouts(sandbox.cwd);

  return sandbox;
};

const doctorFailed = (checks: string) =>
  problemText("PACCA_DOCTOR_FAILED", `the doctor ${checks} failed`, DOCTOR_FIX);

describe("pacca doctor", () => {
  it("reports each check in the table's order, and exits 0 when none fails", () => {
    const sandbox = syncedWorkspace();

    expect(pacca(["doctor"], { sandbox })).toStrictEqual({
      status: 0,
      stderr: "",
      stdout: text(
        `✓ settings   ${SETTINGS_OK}`,
        `✓ config     ${configMissing(sandbox)}`,
        `✓ workspace  ${enclosing(sandbox)} is a workspace, and every repository has a checkout`
      ),
    });
  });

  it("finds the workspace from a subdirectory of it", () => {
    const sandbox = syncedWorkspace();
    const below = path.join(sandbox.cwd, "pacca-cortex-api", "dev", "src");

    mkdirSync(below, { recursive: true });

    expect(pacca(["doctor"], { cwd: below, sandbox }).stdout).toContain(
      `✓ workspace  ${enclosing(sandbox)} is a workspace`
    );
  });

  it("warns about each repository with no checkout, and still exits 0", () => {
    const sandbox = makeWorkspaceSandbox();

    makeCheckouts(
      sandbox.cwd,
      REPO_NAMES.filter(
        (repo) => repo !== "pacca-cortex-ui" && repo !== "pacca-agent-runner"
      )
    );

    expect(pacca(["doctor"], { sandbox })).toStrictEqual({
      status: 0,
      stderr: "",
      stdout: text(
        `✓ settings   ${SETTINGS_OK}`,
        `✓ config     ${configMissing(sandbox)}`,
        `! workspace  ${enclosing(sandbox)} is a workspace, but 2 repositories have no checkout: pacca-cortex-ui and pacca-agent-runner`,
        `${UNDER}fix: run \`pacca sync pacca-cortex-ui pacca-agent-runner\``
      ),
    });
  });

  it("counts a link that leads nowhere as no checkout", () => {
    const sandbox = syncedWorkspace();

    rmSync(path.join(sandbox.cwd, "pacca-cortex-ui", "dev"), {
      recursive: true,
    });

    expect(pacca(["doctor"], { sandbox }).stdout).toContain(
      [
        `! workspace  ${enclosing(sandbox)} is a workspace, but pacca-cortex-ui has no checkout`,
        `${UNDER}fix: run \`pacca sync pacca-cortex-ui\``,
      ].join("\n")
    );
  });

  it("says a workspace with no checkout at all was never synced", () => {
    const sandbox = makeWorkspaceSandbox();

    expect(pacca(["doctor"], { sandbox }).stdout).toContain(
      [
        `! workspace  ${enclosing(sandbox)} ${NEVER_SYNCED}`,
        `${UNDER}fix: run \`pacca sync\``,
      ].join("\n")
    );
  });

  it("fails the workspace check outside a workspace, and exits 1 with every check reported", () => {
    const sandbox = makeSandbox();

    expect(pacca(["doctor"], { sandbox })).toStrictEqual({
      status: 1,
      stderr: doctorFailed("check 'workspace'"),
      stdout: text(
        `✓ settings   ${SETTINGS_OK}`,
        `✓ config     ${configMissing(sandbox)}`,
        `✗ workspace  no workspace at or above '${sandbox.cwd}', and none was given or saved`,
        `${UNDER}fix: ${NO_WORKSPACE_FIX}`
      ),
    });
  });

  it("lists every invalid variable and every problem in the saved config", () => {
    const sandbox = syncedWorkspace();
    const file = `config file '${sandbox.configFile}'`;

    writeConfig(
      sandbox.configFile,
      JSON.stringify({ branch: "a..b", colour: true })
    );

    expect(
      pacca(["doctor"], {
        env: { PACCA_BRANCH: "x..y", PACCA_JOBS: "0" },
        sandbox,
      })
    ).toStrictEqual({
      status: 1,
      stderr: doctorFailed("check 'settings'"),
      stdout: text(
        `✗ settings   ${[
          "variable PACCA_BRANCH 'x..y' is not a valid branch name",
          "variable PACCA_JOBS '0' is not a whole number from 1 to 32",
          `${file} has branch "a..b", which is not a valid branch name`,
          `${file} has an unknown key 'colour', set to true`,
        ].join("; ")}`,
        `${UNDER}fix: ${[
          "set PACCA_BRANCH to a valid branch name, or unset it",
          "set PACCA_JOBS to a whole number from 1 to 32, or unset it",
          "fix it, or delete it and run `pacca setup` again",
        ].join("; ")}`,
        `✓ config     the config file is '${sandbox.configFile}'`,
        `✓ workspace  ${enclosing(sandbox)} is a workspace, and every repository has a checkout`
      ),
    });
  });

  it("answers in JSON with ok: false, PACCA_DOCTOR_FAILED, and every check", () => {
    const sandbox = makeSandbox();

    const { status, stderr, stdout } = pacca(["doctor", "--json"], {
      env: { PACCA_JOBS: "0" },
      sandbox,
    });

    const envelope: unknown = JSON.parse(stdout);

    expect({ envelope, status, stderr }).toStrictEqual({
      envelope: {
        schemaVersion: 1,
        command: "doctor",
        ok: false,
        errors: [
          {
            code: "PACCA_DOCTOR_FAILED",
            message: "the doctor checks 'settings' and 'workspace' failed",
            fix: DOCTOR_FIX,
          },
        ],
        result: {
          checks: [
            {
              id: "settings",
              status: "fail",
              summary:
                "variable PACCA_JOBS '0' is not a whole number from 1 to 32",
              fix: "set PACCA_JOBS to a whole number from 1 to 32, or unset it",
            },
            {
              id: "config",
              status: "ok",
              summary: configMissing(sandbox),
              fix: null,
            },
            {
              id: "workspace",
              status: "fail",
              summary: `no workspace at or above '${sandbox.cwd}', and none was given or saved`,
              fix: NO_WORKSPACE_FIX,
            },
          ],
        },
      },
      status: 1,
      stderr: doctorFailed("checks 'settings' and 'workspace'"),
    });
  });

  it("answers in JSON with ok: true when no check fails", () => {
    const sandbox = makeWorkspaceSandbox();

    const { status, stderr, stdout } = pacca(["--json", "doctor"], {
      sandbox,
    });

    const envelope: unknown = JSON.parse(stdout);

    expect({ envelope, status, stderr }).toStrictEqual({
      envelope: {
        schemaVersion: 1,
        command: "doctor",
        ok: true,
        result: {
          checks: [
            {
              id: "settings",
              status: "ok",
              summary: SETTINGS_OK,
              fix: null,
            },
            {
              id: "config",
              status: "ok",
              summary: configMissing(sandbox),
              fix: null,
            },
            {
              id: "workspace",
              status: "warn",
              summary: `${enclosing(sandbox)} ${NEVER_SYNCED}`,
              fix: "run `pacca sync`",
            },
          ],
        },
      },
      status: 0,
      stderr: "",
    });
  });

  it("takes -C, then PACCA_WORKSPACE, then the enclosing workspace, then the saved one", () => {
    const sandbox = makeWorkspaceSandbox();

    const workspace = (name: string) => {
      const dir = path.join(sandbox.home, name);

      mkdirSync(path.join(dir, ".pacca", "checkouts"), { recursive: true });

      return dir;
    };

    const named = {
      flag: workspace("flag"),
      saved: workspace("saved"),
      variable: workspace("variable"),
    };

    const below = path.join(sandbox.cwd, "deep", "below");

    mkdirSync(below, { recursive: true });
    writeConfig(sandbox.configFile, JSON.stringify({ workspace: named.saved }));

    const workspaceLine = (
      args: readonly string[],
      cwd: string,
      variable: string | null
    ) =>
      pacca([...args, "doctor"], {
        cwd,
        sandbox,
        env: { PACCA_WORKSPACE: variable },
      })
        .stdout.split("\n")
        .find((line) => line.startsWith("! workspace"));

    expect([
      workspaceLine(["-C", named.flag], below, named.variable),
      workspaceLine([], below, named.variable),
      workspaceLine([], below, null),
      workspaceLine([], sandbox.home, null),
    ]).toStrictEqual([
      `! workspace  '${named.flag}', from -C, ${NEVER_SYNCED}`,
      `! workspace  '${named.variable}', from PACCA_WORKSPACE, ${NEVER_SYNCED}`,
      `! workspace  ${enclosing(sandbox)} ${NEVER_SYNCED}`,
      `! workspace  '${named.saved}', from the saved config, ${NEVER_SYNCED}`,
    ]);
  });
});
