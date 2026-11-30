import {
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readlinkSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { readlink } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import { describe, expect, it, onTestFinished } from "vite-plus/test";

import { REPOS } from "../domain/repos.ts";
import { unlessGone } from "./files.ts";
import { pointLink, readLinks, readLinkSlot } from "./links.ts";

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

const REPO = "pacca-cortex-api";

const makeWorkspace = () => {
  const root = makeRoot();
  const workspace = makeDir(root, "work");

  return {
    root,
    workspace,
    checkouts: path.join(workspace, ".pacca", "checkouts"),
    dev: makeDir(workspace, REPO, "dev"),
    feature: makeDir(workspace, REPO, "feature_x"),
  };
};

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

describe(readLinkSlot, () => {
  it("reads nothing where no link is, even with no .pacca/checkouts/", async () => {
    const { workspace } = makeWorkspace();

    await expect(readLinkSlot(workspace, REPO)).resolves.toStrictEqual({
      kind: "missing",
    });
  });

  it("reads the target a symlink holds, whether or not it leads anywhere", async () => {
    const { checkouts, workspace } = makeWorkspace();

    makeDir(checkouts);
    symlinkSync("../../pacca-cortex-api/gone", path.join(checkouts, REPO));

    await expect(readLinkSlot(workspace, REPO)).resolves.toStrictEqual({
      kind: "symlink",
      target: "../../pacca-cortex-api/gone",
    });
  });

  it.each([
    { kind: "a directory", make: makeDir },
    { kind: "a file", make: makeFile },
  ])("reads $kind in the link's place as something else", async ({ make }) => {
    const { checkouts, workspace } = makeWorkspace();

    make(checkouts, REPO);

    await expect(readLinkSlot(workspace, REPO)).resolves.toStrictEqual({
      kind: "other",
    });
  });
});

describe(pointLink, () => {
  it("makes .pacca/checkouts/ and points the link at a checkout inside the workspace, relative to that directory", async () => {
    const { checkouts, dev, workspace } = makeWorkspace();

    const target = await pointLink({
      workspace,
      checkout: dev,
      pid: 4242,
      previous: null,
      repo: REPO,
    });

    expect({
      target,
      entries: readdirSync(checkouts),
      held: readlinkSync(path.join(checkouts, REPO)),
      leadsTo: realpathSync(path.join(checkouts, REPO)),
    }).toStrictEqual({
      entries: [REPO],
      held: "../../pacca-cortex-api/dev",
      leadsTo: dev,
      target: "../../pacca-cortex-api/dev",
    });
  });

  it("points the link at a checkout outside the workspace by its absolute path", async () => {
    const { checkouts, root, workspace } = makeWorkspace();
    const outside = makeDir(root, "elsewhere", REPO);

    const target = await pointLink({
      workspace,
      checkout: outside,
      pid: 4242,
      previous: null,
      repo: REPO,
    });

    expect({
      target,
      held: readlinkSync(path.join(checkouts, REPO)),
    }).toStrictEqual({ held: outside, target: outside });
  });

  it("judges inside and outside by the workspace's real path, when the workspace is given through a symlink", async () => {
    const { dev, root, workspace } = makeWorkspace();
    const alias = path.join(root, "alias");

    symlinkSync(workspace, alias);

    await expect(
      pointLink({
        checkout: dev,
        pid: 4242,
        previous: null,
        repo: REPO,
        workspace: alias,
      })
    ).resolves.toBe("../../pacca-cortex-api/dev");
  });

  it("does not take a sibling directory whose name starts with the workspace's for the workspace", async () => {
    const { root, workspace } = makeWorkspace();
    const sibling = makeDir(root, "work-other", REPO);

    await expect(
      pointLink({
        workspace,
        checkout: sibling,
        pid: 4242,
        previous: null,
        repo: REPO,
      })
    ).resolves.toBe(sibling);
  });

  it("replaces a link that holds another target, and leaves no new link behind", async () => {
    const { checkouts, feature, workspace } = makeWorkspace();

    makeDir(checkouts);
    symlinkSync("../../pacca-cortex-api/dev", path.join(checkouts, REPO));

    const target = await pointLink({
      workspace,
      checkout: feature,
      pid: 4242,
      previous: "../../pacca-cortex-api/dev",
      repo: REPO,
    });

    expect({
      target,
      entries: readdirSync(checkouts),
      held: readlinkSync(path.join(checkouts, REPO)),
    }).toStrictEqual({
      entries: [REPO],
      held: "../../pacca-cortex-api/feature_x",
      target: "../../pacca-cortex-api/feature_x",
    });
  });

  it("removes a new link that an earlier run with the same pid left behind", async () => {
    const { checkouts, feature, workspace } = makeWorkspace();

    makeDir(checkouts);
    symlinkSync("stale", path.join(checkouts, `${REPO}.new-4242`));

    await pointLink({
      workspace,
      checkout: feature,
      pid: 4242,
      previous: null,
      repo: REPO,
    });

    expect({
      entries: readdirSync(checkouts),
      held: readlinkSync(path.join(checkouts, REPO)),
    }).toStrictEqual({
      entries: [REPO],
      held: "../../pacca-cortex-api/feature_x",
    });
  });

  it("leaves a link that already holds the target as it is", async () => {
    const { checkouts, dev, workspace } = makeWorkspace();
    const file = path.join(checkouts, REPO);

    makeDir(checkouts);
    symlinkSync("../../pacca-cortex-api/dev", file);

    const before = lstatSync(file, { bigint: true });

    await pointLink({
      workspace,
      checkout: dev,
      pid: 4242,
      previous: "../../pacca-cortex-api/dev",
      repo: REPO,
    });

    const after = lstatSync(file, { bigint: true });

    expect({ ino: after.ino, mtime: after.mtimeNs }).toStrictEqual({
      ino: before.ino,
      mtime: before.mtimeNs,
    });
  });

  it("removes its new link when the rename fails, and gives the error back", async () => {
    const { checkouts, feature, workspace } = makeWorkspace();

    makeDir(checkouts, REPO);

    await expect(
      pointLink({
        workspace,
        checkout: feature,
        pid: 4242,
        previous: null,
        repo: REPO,
      })
    ).rejects.toMatchObject({ code: "EISDIR" });

    expect(readdirSync(checkouts)).toStrictEqual([REPO]);
  });

  it("never leaves the link missing while it swaps targets, as a reader that runs alongside sees", async () => {
    const { checkouts, dev, feature, workspace } = makeWorkspace();
    const file = path.join(checkouts, REPO);
    const swaps = 200;
    const seen = new Set<string>();
    let swapping = true;

    makeDir(checkouts);
    symlinkSync("../../pacca-cortex-api/dev", file);

    const swap = async () => {
      let previous: string | null = "../../pacca-cortex-api/dev";

      for (let round = 0; round < swaps; round += 1) {
        // oxlint-disable-next-line no-await-in-loop -- each swap starts from the target the one before it wrote
        previous = await pointLink({
          previous,
          workspace,
          checkout: round % 2 === 0 ? feature : dev,
          pid: 4242,
          repo: REPO,
        });
      }

      swapping = false;
    };

    const read = async () => {
      // oxlint-disable-next-line no-unmodified-loop-condition -- swap() sets swapping to false from the other side of Promise.all
      while (swapping) {
        // oxlint-disable-next-line no-await-in-loop -- the reader looks again only after its last look, as a person or a compose call would
        const held = await unlessGone(readlink(file), ["ENOENT"]);

        seen.add(held ?? "missing");
      }
    };

    await Promise.all([swap(), read(), read(), read()]);

    expect(seen.has("missing")).toBeFalsy();
  });
});
