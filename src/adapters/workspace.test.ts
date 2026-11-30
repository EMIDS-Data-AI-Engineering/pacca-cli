import {
  mkdirSync,
  mkdtempSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import { describe, expect, it, onTestFinished } from "vite-plus/test";

import { REPOS } from "../domain/repos.ts";
import { chooseWorkspace, readLinks, stateOf } from "./workspace.ts";

const makeRoot = () => {
  const root = realpathSync(mkdtempSync(path.join(tmpdir(), "pacca-unit-")));

  onTestFinished(() => {
    rmSync(root, { force: true, recursive: true });
  });

  return root;
};

const makeDir = (...parts: readonly string[]) => {
  const dir = path.join(...parts);

  mkdirSync(dir, { recursive: true });

  return dir;
};

const makeFile = (...parts: readonly string[]) => {
  const file = path.join(...parts);

  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, "");

  return file;
};

describe(stateOf, () => {
  it.each([
    { layout: () => {}, name: "an empty directory", state: "other" },
    {
      layout: (dir: string) => makeDir(dir, ".pacca", "checkouts"),
      name: "a directory with .pacca/checkouts/",
      state: "workspace",
    },
    {
      layout: (dir: string) => makeFile(dir, ".pacca", "checkouts"),
      name: "a directory where .pacca/checkouts is a file",
      state: "other",
    },
    {
      layout: (dir: string) => makeDir(dir, "pacca-cortex-api", ".git"),
      name: "a directory with a clone of a repository in the table",
      state: "workspace",
    },
    {
      layout: (dir: string) => makeFile(dir, "pacca-cortex-api", ".git"),
      name: "a directory with a bare layout's .git file",
      state: "workspace",
    },
    {
      layout: (dir: string) => makeDir(dir, "pacca-cortex-api", "dev"),
      name: "a directory with a repository's directory but no .git",
      state: "other",
    },
    {
      layout: (dir: string) => makeDir(dir, "some-other-repo", ".git"),
      name: "a directory with a clone of a repository not in the table",
      state: "other",
    },
  ])("calls $name $state", async ({ layout, state }) => {
    const dir = makeDir(makeRoot(), "dir");

    layout(dir);

    await expect(stateOf(dir)).resolves.toBe(state);
  });

  it("calls a file other, and a path that is not there missing", async () => {
    const root = makeRoot();

    await expect(
      Promise.all([
        stateOf(makeFile(root, "file")),
        stateOf(path.join(root, "nothing")),
        stateOf(path.join(root, "file", "below")),
      ])
    ).resolves.toStrictEqual(["other", "missing", "missing"]);
  });
});

const layout = () => {
  const root = makeRoot();

  const workspace = (name: string) => {
    const dir = makeDir(root, name);

    makeDir(dir, ".pacca", "checkouts");

    return dir;
  };

  return {
    root,
    enclosing: workspace("enclosing"),
    flag: workspace("flag"),
    outside: makeDir(root, "outside"),
    saved: workspace("saved"),
    variable: workspace("variable"),
  };
};

describe(chooseWorkspace, () => {
  it("takes -C, then PACCA_WORKSPACE, then the enclosing workspace, then the saved one", async () => {
    const dirs = layout();
    const cwd = makeDir(dirs.enclosing, "deep", "below");

    const lookups = await Promise.all([
      chooseWorkspace({
        cwd,
        flag: "../../../flag",
        saved: dirs.saved,
        variable: dirs.variable,
      }),
      chooseWorkspace({
        cwd,
        flag: null,
        saved: dirs.saved,
        variable: "../../../variable",
      }),
      chooseWorkspace({ cwd, flag: null, saved: dirs.saved, variable: "" }),
      chooseWorkspace({
        cwd: dirs.outside,
        flag: null,
        saved: dirs.saved,
      }),
      chooseWorkspace({
        cwd: dirs.outside,
        flag: null,
      }),
    ]);

    expect(lookups.map(({ chosen }) => chosen)).toStrictEqual([
      { dir: dirs.flag, from: "flag", state: "workspace" },
      { dir: dirs.variable, from: "variable", state: "workspace" },
      { dir: dirs.enclosing, from: "enclosing", state: "workspace" },
      { dir: dirs.saved, from: "saved", state: "workspace" },
      null,
    ]);
  });

  it("takes the nearest enclosing workspace", async () => {
    const outer = makeDir(makeRoot(), "outer");
    const inner = makeDir(outer, "inner");

    makeDir(outer, ".pacca", "checkouts");
    makeDir(inner, "pacca-cortex-ui", ".git");

    const { chosen } = await chooseWorkspace({
      cwd: makeDir(inner, "src"),
      flag: null,
    });

    expect(chosen).toStrictEqual({
      dir: inner,
      from: "enclosing",
      state: "workspace",
    });
  });

  it("keeps a named directory that is not a workspace, and says so", async () => {
    const dirs = layout();

    const { chosen } = await chooseWorkspace({
      cwd: dirs.enclosing,
      flag: path.join(dirs.root, "missing"),
    });

    expect(chosen).toStrictEqual({
      dir: path.join(dirs.root, "missing"),
      from: "flag",
      state: "missing",
    });
  });
});

describe(readLinks, () => {
  it("reads each repository's link in table order: what it holds, and the checkout it leads to", async () => {
    const workspace = makeDir(makeRoot(), "work");
    const links = makeDir(workspace, ".pacca", "checkouts");
    const elsewhere = makeDir(makeRoot(), "elsewhere");
    const inside = makeDir(workspace, "pacca-cortex-api", "dev");

    const link = (repo: string, target: string) => {
      symlinkSync(target, path.join(links, repo));
    };

    link("pacca-cortex-api", "../../pacca-cortex-api/dev");
    link("pacca-cortex-ui", elsewhere);
    link("pacca-synapse-api", "../../pacca-synapse-api/gone");
    makeDir(links, "pacca-synapse-ui");
    link("pacca-requirements", makeFile(workspace, "file"));
    link("pacca-agent-runner", "pacca-agent-runner");

    const special = new Map([
      [
        "pacca-cortex-api",
        { link: "../../pacca-cortex-api/dev", checkout: inside },
      ],
      ["pacca-cortex-ui", { link: elsewhere, checkout: elsewhere }],
      [
        "pacca-synapse-api",
        { link: "../../pacca-synapse-api/gone", checkout: null },
      ],
      [
        "pacca-requirements",
        { link: path.join(workspace, "file"), checkout: null },
      ],
      ["pacca-agent-runner", { link: "pacca-agent-runner", checkout: null }],
    ]);

    await expect(readLinks(workspace)).resolves.toStrictEqual(
      REPOS.map((repo) => ({
        repo,
        ...(special.get(repo) ?? { link: null, checkout: null }),
      }))
    );
  });

  it("reads no link in a workspace that has no .pacca/checkouts/", async () => {
    const workspace = makeDir(makeRoot(), "work");

    makeDir(workspace, "pacca-cortex-api", ".git");

    await expect(readLinks(workspace)).resolves.toStrictEqual(
      REPOS.map((repo) => ({ repo, link: null, checkout: null }))
    );
  });
});
