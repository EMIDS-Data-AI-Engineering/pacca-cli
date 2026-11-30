import type { Runner } from "../adapters/run.ts";
import { readLinks } from "../adapters/workspace.ts";
import { explain } from "../diagnostics/catalog.ts";
import type { Tolerable } from "../domain/commands.ts";
import { listOf } from "../domain/format.ts";
import type { Problem } from "../domain/problems.ts";
import type { Check, CheckId, DoctorResult } from "../domain/results.ts";
import { TOOLS } from "../domain/tools.ts";
import { WORKSPACE_SOURCE } from "../domain/workspace.ts";
import type { WorkspaceLookup } from "../domain/workspace.ts";

const ok = (id: CheckId, text: string) =>
  ({ id, status: "ok", summary: text, fix: null }) satisfies Check;

const notOk = (
  id: CheckId,
  status: "fail" | "warn",
  summary: string,
  fix: string
) => ({ id, status, summary, fix }) satisfies Check;

const GIT_VERSION = /^git version (?<version>\S+)/u;

const AGAIN = "then run `pacca doctor` again";

const gitCheck = async (runner: Runner, cwd: string) => {
  const found = await runner.find("git");

  if (found === null) {
    return notOk(
      "git",
      "fail",
      `git is not on PATH, and ${TOOLS.git.neededBy} need it`,
      `install git, ${AGAIN}`
    );
  }

  const { code, stdout } = await runner.run("git", ["--version"], {
    cwd,
    variant: "doctor",
  });

  const version = GIT_VERSION.exec(stdout)?.groups?.version;

  return code === 0 && version !== undefined
    ? ok("git", `git ${version}, at '${found}'`)
    : notOk(
        "git",
        "fail",
        `'${found}' is on PATH, but \`git --version\` printed no version`,
        `reinstall git, ${AGAIN}`
      );
};

const settingsCheck = (
  tolerated: readonly Problem<Tolerable>[],
  configExists: boolean
) => {
  if (tolerated.length === 0) {
    return ok(
      "settings",
      configExists
        ? "every variable and the saved config are valid"
        : "every variable is valid, and nothing is saved"
    );
  }

  const explained = tolerated.map((problem) => explain(problem));

  return notOk(
    "settings",
    "fail",
    explained.map(({ why }) => why).join("; "),
    [...new Set(explained.map(({ fix }) => fix))].join("; ")
  );
};

const configCheck = ({ exists, file }: DoctorInput["config"]) =>
  ok(
    "config",
    exists
      ? `the config file is '${file}'`
      : `the config file '${file}' does not exist, so nothing is saved`
  );

const withoutCheckout = (found: string, repos: readonly string[]) =>
  repos.length === 1
    ? `${found}, but ${listOf(repos)} has no checkout`
    : `${found}, but ${repos.length} repositories have no checkout: ${listOf(repos)}`;

const workspaceCheck = async ({ chosen, cwd }: WorkspaceLookup) => {
  if (chosen?.state !== "workspace") {
    const { fix, why } = explain({
      chosen,
      cwd,
      code: "PACCA_NO_WORKSPACE",
      mayMake: false,
    });

    return notOk("workspace", "fail", why, fix);
  }

  const links = await readLinks(chosen.dir);

  const missing = links.flatMap(({ checkout, repo }) =>
    checkout === null ? [repo] : []
  );

  const found = `'${chosen.dir}', from ${WORKSPACE_SOURCE[chosen.from]}, is a workspace`;

  if (missing.length === 0) {
    return ok("workspace", `${found}, and every repository has a checkout`);
  }

  if (missing.length === links.length) {
    return notOk(
      "workspace",
      "warn",
      `${found}, but no repository has a checkout, so it was never synced`,
      "run `pacca sync`"
    );
  }

  return notOk(
    "workspace",
    "warn",
    withoutCheckout(found, missing),
    `run \`pacca sync ${missing.join(" ")}\``
  );
};

interface DoctorInput {
  readonly config: { readonly exists: boolean; readonly file: string };
  readonly runner: Runner;
  readonly tolerated: readonly Problem<Tolerable>[];
  readonly workspace: WorkspaceLookup;
}

export const doctor = async ({
  config,
  runner,
  tolerated,
  workspace,
}: DoctorInput) => {
  const checks = [
    await gitCheck(runner, workspace.cwd),
    settingsCheck(tolerated, config.exists),
    configCheck(config),
    await workspaceCheck(workspace),
  ];

  const [first, ...rest] = checks.flatMap(({ id, status }) =>
    status === "fail" ? [id] : []
  );

  return {
    problems:
      first === undefined
        ? []
        : [{ checks: [first, ...rest], code: "PACCA_DOCTOR_FAILED" } as const],
    value: { checks } satisfies DoctorResult,
  };
};
