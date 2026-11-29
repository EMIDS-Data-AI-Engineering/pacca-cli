import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vite-plus/test";

import { makeSandbox, pacca, problemText } from "../support/helpers.ts";

const FIX =
  "name a workspace with -C <dir>, or run `pacca setup` inside one to save it";

const MAKE_FIX =
  "name a directory with -C <dir> to make a workspace there, or run `pacca setup` inside a workspace to save it";

const NOT_A_WORKSPACE =
  "is not a workspace: a workspace holds .pacca/checkouts/ or a clone of a repository in the table";

const noWorkspace = (why: string, fix = FIX) => ({
  status: 2,
  stderr: problemText("PACCA_NO_WORKSPACE", why, fix),
  stdout: "",
});

describe("the workspace", () => {
  it.each([
    { args: ["status"] },
    { args: ["ps"] },
    { args: ["logs", "backend"] },
    { args: ["compose", "ps"] },
    { args: ["up"] },
    { args: ["link", "cortex-api", "dev"] },
    { args: ["install"] },
    { args: ["migrate"] },
    { args: ["down"] },
    { args: ["setup"] },
  ])("pacca $args refuses a directory that is not a workspace", ({ args }) => {
    const sandbox = makeSandbox();

    expect(pacca(args, { sandbox })).toStrictEqual(
      noWorkspace(
        `no workspace at or above '${sandbox.cwd}', and none was given or saved`
      )
    );
  });

  it.each([{ args: ["sync"] }, { args: ["up", "--sync"] }])(
    "pacca $args makes no workspace in a directory -C does not name",
    ({ args }) => {
      const sandbox = makeSandbox();

      expect(pacca(args, { sandbox })).toStrictEqual(
        noWorkspace(
          `no workspace at or above '${sandbox.cwd}', and none was given or saved`,
          MAKE_FIX
        )
      );
    }
  );

  it("names a directory -C gives that does not exist", () => {
    const sandbox = makeSandbox();

    expect(pacca(["-C", "missing", "status"], { sandbox })).toStrictEqual(
      noWorkspace(
        `'${path.join(sandbox.cwd, "missing")}', from -C, does not exist`
      )
    );
  });

  it("names a directory PACCA_WORKSPACE gives that is not a workspace", () => {
    const sandbox = makeSandbox();

    expect(
      pacca(["status"], { env: { PACCA_WORKSPACE: sandbox.home }, sandbox })
    ).toStrictEqual(
      noWorkspace(`'${sandbox.home}', from PACCA_WORKSPACE, ${NOT_A_WORKSPACE}`)
    );
  });

  it("names a saved workspace that is no longer one", () => {
    const sandbox = makeSandbox();

    mkdirSync(path.dirname(sandbox.configFile), { recursive: true });
    writeFileSync(
      sandbox.configFile,
      JSON.stringify({ workspace: sandbox.home })
    );

    expect(pacca(["status"], { sandbox })).toStrictEqual(
      noWorkspace(
        `'${sandbox.home}', from the saved config, ${NOT_A_WORKSPACE}`
      )
    );
  });
});
