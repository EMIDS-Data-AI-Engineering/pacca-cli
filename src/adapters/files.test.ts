import {
  chmodSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import { describe, expect, it, onTestFinished } from "vite-plus/test";

import { PaccaError } from "../domain/problems.ts";
import {
  readTextUnlessGone,
  removeEmptyDir,
  removeFile,
  replaceFile,
  statOf,
} from "./files.ts";

const makeDir = () => {
  const root = realpathSync(mkdtempSync(path.join(tmpdir(), "pacca-unit-")));

  onTestFinished(() => {
    rmSync(root, { force: true, recursive: true });
  });

  return root;
};

const AT = { pid: 4242, variant: "setup" } as const;

const readOnly = (dir: string) => {
  chmodSync(dir, 0o555);

  onTestFinished(() => {
    chmodSync(dir, 0o755);
  });
};

const problemsOf = (work: () => void) => {
  try {
    work();
  } catch (error) {
    if (error instanceof PaccaError) {
      return error.problems;
    }

    throw error;
  }

  return [];
};

describe(replaceFile, () => {
  it("makes the directory, writes the file with the mode given, and leaves nothing else beside it", () => {
    const dir = path.join(makeDir(), "a", "b");
    const file = path.join(dir, "pacca");

    replaceFile(file, "one\n", { ...AT, mode: 0o755 });

    expect({
      entries: readdirSync(dir),
      mode: statSync(file).mode.toString(8).slice(-3),
      text: readFileSync(file, "utf-8"),
    }).toStrictEqual({ entries: ["pacca"], mode: "755", text: "one\n" });
  });

  it("replaces a file that is there", () => {
    const file = path.join(makeDir(), "config.json");

    writeFileSync(file, "old\n");
    replaceFile(file, "new\n", { ...AT, mode: null });

    expect(readFileSync(file, "utf-8")).toBe("new\n");
  });

  it("fails with PACCA_CANNOT_WRITE, and leaves no new file, when a directory is in the file's place", () => {
    const dir = makeDir();
    const file = path.join(dir, "pacca");

    mkdirSync(file);

    const problems = problemsOf(() => {
      replaceFile(file, "text\n", { ...AT, mode: 0o755 });
    });

    expect(readdirSync(dir)).toStrictEqual(["pacca"]);
    expect(problems).toMatchObject([
      {
        dir,
        file,
        action: "write",
        code: "PACCA_CANNOT_WRITE",
        variant: "setup",
      },
    ]);
  });

  it("fails with PACCA_CANNOT_WRITE, and leaves the directory as it was, when it cannot write in the directory", () => {
    const dir = makeDir();

    readOnly(dir);

    const problems = problemsOf(() => {
      replaceFile(path.join(dir, "pacca"), "text\n", { ...AT, mode: 0o755 });
    });

    expect(readdirSync(dir)).toStrictEqual([]);
    expect(problems).toMatchObject([
      { dir, action: "write", code: "PACCA_CANNOT_WRITE" },
    ]);
  });

  it("fails with PACCA_CANNOT_WRITE when a file is in the directory's place", () => {
    const dir = path.join(makeDir(), "bin");

    writeFileSync(dir, "");

    expect(
      problemsOf(() => {
        replaceFile(path.join(dir, "pacca"), "text\n", { ...AT, mode: null });
      }).map(({ code }) => code)
    ).toStrictEqual(["PACCA_CANNOT_WRITE"]);
  });
});

describe(removeFile, () => {
  it("says whether there was a file to remove", () => {
    const file = path.join(makeDir(), "config.json");

    writeFileSync(file, "{}\n");

    expect([
      removeFile(file, "setup --remove"),
      removeFile(file, "setup --remove"),
    ]).toStrictEqual([true, false]);
  });
});

describe(removeFile, () => {
  it("fails with PACCA_CANNOT_WRITE when it cannot remove what is there", () => {
    const dir = path.join(makeDir(), "config.json");

    mkdirSync(dir);

    expect(
      problemsOf(() => {
        removeFile(dir, "setup --remove");
      })
    ).toMatchObject([
      {
        action: "remove",
        code: "PACCA_CANNOT_WRITE",
        file: dir,
        variant: "setup --remove",
      },
    ]);
  });
});

describe(removeEmptyDir, () => {
  it("keeps a file in the directory's place", () => {
    const file = path.join(makeDir(), "pacca");

    writeFileSync(file, "");

    expect([
      removeEmptyDir(file, "setup --remove"),
      readFileSync(file, "utf-8"),
    ]).toStrictEqual([false, ""]);
  });

  it("fails with PACCA_CANNOT_WRITE when it cannot remove an empty directory", () => {
    const parent = makeDir();
    const dir = path.join(parent, "pacca");

    mkdirSync(dir);
    readOnly(parent);

    expect(
      problemsOf(() => {
        removeEmptyDir(dir, "setup --remove");
      })
    ).toMatchObject([
      { action: "remove", code: "PACCA_CANNOT_WRITE", file: dir },
    ]);
  });
});

describe(statOf, () => {
  it("gives null for a path that is gone, and passes on any other error", async () => {
    const dir = makeDir();

    await expect(statOf(path.join(dir, "gone"))).resolves.toBeNull();
    await expect(statOf(path.join(dir, "x".repeat(300)))).rejects.toMatchObject(
      { code: "ENAMETOOLONG" }
    );
  });
});

describe(readTextUnlessGone, () => {
  it("gives null for a missing file, and passes on any other error", () => {
    const dir = makeDir();

    expect(readTextUnlessGone(path.join(dir, "gone"))).toBeNull();
    expect(() => readTextUnlessGone(dir)).toThrow(
      expect.objectContaining({ code: "EISDIR" })
    );
  });
});

describe(removeEmptyDir, () => {
  it("removes an empty directory, and keeps one that holds something", () => {
    const empty = path.join(makeDir(), "pacca");
    const full = path.join(makeDir(), "pacca");

    mkdirSync(empty);
    mkdirSync(full);
    writeFileSync(path.join(full, "other.json"), "{}\n");

    expect([
      removeEmptyDir(empty, "setup --remove"),
      removeEmptyDir(empty, "setup --remove"),
      removeEmptyDir(full, "setup --remove"),
      readdirSync(full),
    ]).toStrictEqual([true, false, false, ["other.json"]]);
  });
});
