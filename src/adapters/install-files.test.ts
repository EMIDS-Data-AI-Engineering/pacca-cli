import {
  chmodSync,
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import { describe, expect, it, onTestFinished } from "vite-plus/test";

import { outputStateOf, STAMP, stampText } from "../domain/install.ts";
import type { OutputDir } from "../domain/recipes.ts";
import {
  declaresPackages,
  finishOutput,
  readOutput,
  removeOutput,
  startOutput,
} from "./install-files.ts";

const FINGERPRINT = "a".repeat(64);

const makeCheckout = () => {
  const root = realpathSync(mkdtempSync(path.join(tmpdir(), "pacca-unit-")));

  onTestFinished(() => {
    rmSync(root, { force: true, recursive: true });
  });

  return root;
};

const fill = (dir: string, names: readonly string[]) => {
  mkdirSync(dir, { recursive: true });

  for (const name of names) {
    writeFileSync(path.join(dir, name), `${name}\n`);
  }
};

const stampIn = (dir: string) => readFileSync(path.join(dir, STAMP), "utf-8");

const OLD_FINGERPRINT = "b".repeat(64);

const installedIn = (dir: string) => {
  fill(dir, []);
  writeFileSync(path.join(dir, STAMP), stampText(OLD_FINGERPRINT, true));
};

const holdOneFile = (dir: string) => {
  const held = path.join(dir, "held");

  fill(held, ["index.js"]);
  chmodSync(held, 0o555);

  onTestFinished(() => {
    chmodSync(held, 0o755);
  });
};

const stateFor = async (
  checkout: string,
  dir: OutputDir,
  fingerprint: string
) => outputStateOf(await readOutput(checkout, dir), fingerprint);

describe(declaresPackages, () => {
  it.each([
    { declares: false, files: {}, what: "no files" },
    {
      declares: false,
      files: { "pyproject.toml": "[tool.ruff]\nline-length = 88\n" },
      what: "a pyproject.toml of tool settings only",
    },
    {
      declares: true,
      files: { "requirements.txt": "fastapi\n" },
      what: "a requirements.txt",
    },
    {
      declares: true,
      files: { "package-lock.json": "{}", "package.json": "{}" },
      what: "a package-lock.json",
    },
    {
      declares: true,
      files: { "pyproject.toml": "[project\nname = 'x'\n" },
      what: "a pyproject.toml that is not TOML, which `pacca install` reports",
    },
  ])("gives $declares for $what", async ({ declares, files }) => {
    const checkout = makeCheckout();

    for (const [name, text] of Object.entries(files)) {
      writeFileSync(path.join(checkout, name), text);
    }

    await expect(declaresPackages(checkout)).resolves.toBe(declares);
  });
});

describe(readOutput, () => {
  it.each([
    { make: () => {}, sight: { kind: "absent" }, what: "nothing" },
    {
      make: (venv: string) => {
        mkdirSync(venv);
      },
      sight: { kind: "empty" },
      what: "an empty directory",
    },
    {
      make: (venv: string) => {
        fill(venv, ["pyvenv.cfg"]);
      },
      sight: { kind: "present", stamp: null },
      what: "a directory with no stamp",
    },
    {
      make: (venv: string) => {
        fill(venv, []);
        writeFileSync(path.join(venv, STAMP), stampText(FINGERPRINT, true));
      },
      sight: { kind: "present", stamp: stampText(FINGERPRINT, true) },
      what: "a directory with a stamp",
    },
    {
      make: (venv: string) => {
        writeFileSync(venv, "");
      },
      sight: { kind: "present", stamp: null },
      what: "a file",
    },
  ])("sees $what as $sight.kind", async ({ make, sight }) => {
    const checkout = makeCheckout();

    make(path.join(checkout, ".venv"));

    await expect(readOutput(checkout, ".venv")).resolves.toStrictEqual(sight);
  });

  it("sees a link to a directory pacca stamped as no one's, since pacca makes no links", async () => {
    const checkout = makeCheckout();
    const elsewhere = path.join(checkout, "elsewhere");

    fill(elsewhere, []);
    writeFileSync(path.join(elsewhere, STAMP), stampText(FINGERPRINT, true));
    symlinkSync(elsewhere, path.join(checkout, ".venv"));

    await expect(readOutput(checkout, ".venv")).resolves.toStrictEqual({
      kind: "present",
      stamp: null,
    });
  });
});

describe(startOutput, () => {
  it("leaves only a stamp that is not complete", async () => {
    const checkout = makeCheckout();
    const modules = path.join(checkout, "node_modules");

    fill(path.join(modules, "left-pad"), ["index.js"]);
    fill(modules, [".package-lock.json"]);
    writeFileSync(path.join(modules, STAMP), stampText("b".repeat(64), true));

    await startOutput(checkout, "node_modules", FINGERPRINT);

    expect({
      entries: readdirSync(modules),
      stamp: stampIn(modules),
    }).toStrictEqual({
      entries: [STAMP],
      stamp: stampText(FINGERPRINT, false),
    });
  });

  it("leaves a directory it could not empty stale, never current for the inputs it held before", async () => {
    const checkout = makeCheckout();
    const modules = path.join(checkout, "node_modules");

    installedIn(modules);
    holdOneFile(modules);

    await expect(
      startOutput(checkout, "node_modules", FINGERPRINT)
    ).rejects.toThrow(/^EACCES: permission denied/u);
    await expect(
      stateFor(checkout, "node_modules", OLD_FINGERPRINT)
    ).resolves.toBe("stale");
  });

  it("makes the directory when there is none", async () => {
    const checkout = makeCheckout();

    await startOutput(checkout, ".venv", FINGERPRINT);

    expect(stampIn(path.join(checkout, ".venv"))).toBe(
      stampText(FINGERPRINT, false)
    );
  });

  it("replaces a link with a directory, and leaves what the link points at alone", async () => {
    const checkout = makeCheckout();
    const elsewhere = path.join(checkout, "elsewhere");
    const modules = path.join(checkout, "node_modules");

    fill(elsewhere, ["kept.js"]);
    symlinkSync(elsewhere, modules);

    await startOutput(checkout, "node_modules", FINGERPRINT);

    expect({
      elsewhere: readdirSync(elsewhere),
      entries: readdirSync(modules),
      isLink: lstatSync(modules).isSymbolicLink(),
    }).toStrictEqual({
      elsewhere: ["kept.js"],
      entries: [STAMP],
      isLink: false,
    });
  });
});

describe(finishOutput, () => {
  it("stamps the directory complete, making it again when the tool removed it", async () => {
    const checkout = makeCheckout();

    await finishOutput(checkout, "node_modules", FINGERPRINT);

    expect(stampIn(path.join(checkout, "node_modules"))).toBe(
      stampText(FINGERPRINT, true)
    );
  });
});

describe(removeOutput, () => {
  it("removes the directory and all it holds", async () => {
    const checkout = makeCheckout();
    const venv = path.join(checkout, ".venv");

    fill(path.join(venv, "bin"), ["python"]);
    writeFileSync(path.join(venv, STAMP), stampText(FINGERPRINT, true));

    await removeOutput(checkout, ".venv");

    expect(existsSync(venv)).toBeFalsy();
  });

  it("leaves a directory it could not remove stale, never current", async () => {
    const checkout = makeCheckout();
    const venv = path.join(checkout, ".venv");

    installedIn(venv);
    holdOneFile(venv);

    await expect(removeOutput(checkout, ".venv")).rejects.toThrow(
      /^EACCES: permission denied/u
    );
    await expect(stateFor(checkout, ".venv", OLD_FINGERPRINT)).resolves.toBe(
      "stale"
    );
  });
});
