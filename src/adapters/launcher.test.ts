// oxlint-disable-next-line no-restricted-imports -- this test runs the launcher's printf lines in a real sh, and createRunner starts only pacca's named programs
import { spawnSync } from "node:child_process";
import {
  chmodSync,
  mkdirSync,
  mkdtempSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir, userInfo } from "node:os";
import path from "node:path";

import * as fc from "fast-check";
import { describe, expect, it, onTestFinished } from "vite-plus/test";

import {
  LAUNCHER_MARKER,
  launcherText,
  MARKER_WITHIN,
} from "../domain/launcher.ts";
import { launcherPlace, readLauncher } from "./launcher.ts";

const makeDir = () => {
  const root = realpathSync(mkdtempSync(path.join(tmpdir(), "pacca-unit-")));

  onTestFinished(() => {
    rmSync(root, { force: true, recursive: true });
  });

  return root;
};

const ENTRY = "/a/src/main.ts";

const PACCAS = launcherText({ describe: () => "no node", entry: ENTRY });

const written = (text: string) => {
  const file = path.join(makeDir(), "pacca");

  writeFileSync(file, text);

  return file;
};

const markerEndingAt = (size: number) => {
  const head = `#!/bin/sh\n# ${"x".repeat(size - LAUNCHER_MARKER.length - 13)}\n`;

  return `${head}${LAUNCHER_MARKER}`;
};

const message = fc
  .string({
    unit: fc.oneof(
      fc.constantFrom(
        "'",
        "\\",
        "\\n",
        "\\c",
        "%",
        "%s",
        "%%",
        "\n",
        "$(x)",
        "null"
      ),
      fc.string({ maxLength: 1, minLength: 1, unit: "binary" })
    ),
  })
  .filter((text) => !text.includes("\0"));

describe(readLauncher, () => {
  it("finds no launcher where there is no file", async () => {
    await expect(
      readLauncher(path.join(makeDir(), "pacca"))
    ).resolves.toStrictEqual({ kind: "absent" });
  });

  it("knows pacca's launcher, and the entry file it runs", async () => {
    await expect(readLauncher(written(PACCAS))).resolves.toStrictEqual({
      entry: ENTRY,
      kind: "paccas",
    });
  });

  it("knows pacca's launcher through a symlink", async () => {
    const link = path.join(makeDir(), "pacca");

    symlinkSync(written(PACCAS), link);

    await expect(readLauncher(link)).resolves.toStrictEqual({
      entry: ENTRY,
      kind: "paccas",
    });
  });

  it("counts a marker line that ends at the 512th byte, at the end of the file or before a newline", async () => {
    const start = markerEndingAt(MARKER_WITHIN);

    expect(Buffer.byteLength(start)).toBe(MARKER_WITHIN);

    await expect(readLauncher(written(start))).resolves.toMatchObject({
      kind: "paccas",
    });
    await expect(
      readLauncher(written(`${start}\nexec node\n`))
    ).resolves.toMatchObject({ kind: "paccas" });
  });

  it.each([
    { name: "a script without the marker", text: "#!/bin/sh\necho mine\n" },
    {
      name: "a marker line that ends after the 512th byte",
      text: `${markerEndingAt(MARKER_WITHIN + 1)}\n`,
    },
    {
      name: "a marker line cut by the 512th byte",
      text: `${markerEndingAt(MARKER_WITHIN)}x\n`,
    },
  ])("calls $name someone else's", async ({ text }) => {
    await expect(readLauncher(written(text))).resolves.toStrictEqual({
      kind: "foreign",
    });
  });

  it("knows a short launcher whose last line is the marker, with no newline after it", async () => {
    await expect(
      readLauncher(written(`#!/bin/sh\n${LAUNCHER_MARKER}`))
    ).resolves.toStrictEqual({ entry: null, kind: "paccas" });
  });

  it("calls a directory, a dangling symlink, a symlink loop, a symlink through a file, and a file it cannot read someone else's", async () => {
    const dir = makeDir();
    const unreadable = written(PACCAS);
    const at = (name: string) => path.join(dir, name);

    mkdirSync(at("directory"));
    writeFileSync(at("file"), "");
    symlinkSync(at("gone"), at("dangling"));
    symlinkSync(at("loop"), at("loop"));
    symlinkSync(path.join(at("file"), "pacca"), at("through"));
    chmodSync(unreadable, 0o000);

    const states = await Promise.all(
      [
        at("directory"),
        at("dangling"),
        at("loop"),
        at("through"),
        unreadable,
      ].map(readLauncher)
    );

    expect(states).toStrictEqual(
      Array.from({ length: 5 }, () => ({ kind: "foreign" }))
    );
  });
});

describe(launcherPlace, () => {
  const HOME = "/home/you";
  const BIN = "/home/you/.local/bin";

  it.each([
    { expected: true, searchPath: `/usr/bin:${BIN}` },
    { expected: true, searchPath: `${BIN}/` },
    { expected: true, searchPath: "/home/you/.local/x/../bin" },
    { expected: false, searchPath: "/usr/bin:/bin" },
    { expected: false, searchPath: ".local/bin" },
    { expected: false, searchPath: null },
  ])(
    "puts the launcher in ~/.local/bin, which is on PATH '$searchPath': $expected",
    ({ expected, searchPath }) => {
      const env = searchPath === null ? { HOME } : { HOME, PATH: searchPath };

      expect(launcherPlace(env)).toStrictEqual({
        dir: BIN,
        file: path.join(BIN, "pacca"),
        onPath: expected,
      });
    }
  );

  it("takes the home directory from the system when HOME is unset", () => {
    expect(launcherPlace({}).dir).toBe(
      path.join(userInfo().homedir, ".local", "bin")
    );
  });
});

describe(launcherText, () => {
  it("prints any message as sh's printf gets it, byte for byte, with the version node gives", () => {
    const dir = makeDir();
    const launcher = path.join(dir, "launcher");
    const noNode = path.join(dir, "none");
    const oldNode = path.join(dir, "old");

    mkdirSync(noNode);
    mkdirSync(oldNode);
    writeFileSync(path.join(oldNode, "node"), "#!/bin/sh\necho v22.12.0\n");
    chmodSync(path.join(oldNode, "node"), 0o755);

    const runWith = (searchPath: string) => {
      const { status, stderr, stdout } = spawnSync(launcher, [], {
        encoding: "utf-8",
        env: { PATH: searchPath },
      });

      return { status, stderr, stdout };
    };

    fc.assert(
      fc.property(message, message, message, (missing, before, after) => {
        writeFileSync(
          launcher,
          launcherText({
            describe: ({ reason }) =>
              reason.kind === "missing"
                ? missing
                : `${before}${reason.version}${after}`,
            entry: "/nowhere/main.ts",
          })
        );
        chmodSync(launcher, 0o755);

        expect([runWith(noNode), runWith(oldNode)]).toStrictEqual([
          { status: 1, stderr: `${missing}\n`, stdout: "" },
          { status: 1, stderr: `${before}v22.12.0${after}\n`, stdout: "" },
        ]);
      }),
      { numRuns: 20 }
    );
  });

  it.each([
    { name: "26 or later", version: "v26.13.1" },
    { name: "not a number", version: "weird" },
    { name: "empty", version: "" },
  ])(
    "runs a node whose version is $name on the entry file, with the arguments as given",
    ({ version }) => {
      const dir = makeDir();
      const launcher = path.join(dir, "launcher");
      const bin = path.join(dir, "bin");

      mkdirSync(bin);
      writeFileSync(
        path.join(bin, "node"),
        `#!/bin/sh\nif [ "$1" = --version ]; then echo '${version}'; exit; fi\nprintf '[%s]' "$@"\n`
      );
      chmodSync(path.join(bin, "node"), 0o755);
      writeFileSync(launcher, PACCAS);
      chmodSync(launcher, 0o755);

      const { status, stderr, stdout } = spawnSync(
        launcher,
        ["a b", "$HOME", ""],
        { encoding: "utf-8", env: { PATH: bin } }
      );

      expect({ status, stderr, stdout }).toStrictEqual({
        status: 0,
        stderr: "",
        stdout: `[${ENTRY}][a b][$HOME][]`,
      });
    }
  );
});
