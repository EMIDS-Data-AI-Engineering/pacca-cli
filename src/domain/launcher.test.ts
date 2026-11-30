import * as fc from "fast-check";
import { describe, expect, it } from "vite-plus/test";

import {
  isMarked,
  LAUNCHER_MARKER,
  launcherEntry,
  launcherText,
} from "./launcher.ts";
import type { Problem } from "./problems.ts";

const describeNode = ({ reason }: Problem<"PACCA_NODE_UNUSABLE">) =>
  reason.kind === "missing" ? "no node" : `node ${reason.version}`;

const textFor = (entry: string) =>
  launcherText({ entry, describe: describeNode });

const tricky = fc.oneof(
  fc.constantFrom("'", "'\\''", "\\", "%", "%s", "\n", "$", '"', "`", " "),
  fc.string({ maxLength: 1, minLength: 1, unit: "binary" })
);

const anyText = fc.string({ unit: tricky });

const oneLine = anyText.filter(
  (text) => !text.includes("\n") && text !== LAUNCHER_MARKER
);

describe(launcherText, () => {
  it("asks describe for pacca's error when node is missing and when it is old", () => {
    const asked: Problem<"PACCA_NODE_UNUSABLE">[] = [];

    launcherText({
      describe: (problem) => {
        asked.push(problem);

        return "";
      },
      entry: "/a/src/main.ts",
    });

    expect(
      asked.map(({ code, reason }) => ({ code, kind: reason.kind }))
    ).toStrictEqual([
      { code: "PACCA_NODE_UNUSABLE", kind: "missing" },
      { code: "PACCA_NODE_UNUSABLE", kind: "old" },
    ]);
  });

  it("starts with sh and the marker, and ends by running the entry file with node", () => {
    const [shebang, marker, ...rest] = textFor("/a/src/main.ts").split("\n");

    expect({ marker, shebang, last: rest.at(-2) }).toStrictEqual({
      last: `exec 'node' '/a/src/main.ts' "$@"`,
      marker: LAUNCHER_MARKER,
      shebang: "#!/bin/sh",
    });
  });

  it("prints what describe gives as printf formats, with %s for the version and its own % and \\ escaped", () => {
    const text = launcherText({
      describe: ({ reason }) =>
        reason.kind === "missing"
          ? "100% \\ missing"
          : `old ${reason.version}\nnext`,
      entry: "/a/src/main.ts",
    });

    expect(
      text.split("\n").filter((line) => line.trimStart().startsWith("printf"))
    ).toStrictEqual([
      String.raw`  printf '100%% \\ missing\n' >&2`,
      String.raw`    printf 'old %s\nnext\n' "$pacca_node_version" >&2`,
    ]);
  });
});

describe(launcherEntry, () => {
  it.each([
    "/a/src/main.ts",
    "/home/you/my pacca/dist/main.mjs",
    "/it's/src/main.ts",
    String.raw`/a/$HOME/\n/"q"/main.ts`,
  ])("reads back the entry file %s from the launcher", (entry) => {
    expect(launcherEntry(textFor(entry))).toBe(entry);
  });

  it("reads back any entry file, whatever quotes, backslashes, or newlines it holds", () => {
    fc.assert(
      fc.property(anyText, (entry) => {
        expect(launcherEntry(textFor(entry))).toBe(entry);
      })
    );
  });

  it.each([
    "exec node /a/main.ts",
    `# exec 'node' '/a/main.ts' "$@"`,
    `exec 'node' '/a/main.ts' "$@" --inspect`,
  ])(
    "gives null when no line runs an entry file the way setup writes it: %s",
    (exec) => {
      expect(
        launcherEntry(`#!/bin/sh\n${LAUNCHER_MARKER}\n${exec}\n`)
      ).toBeNull();
    }
  );
});

describe(isMarked, () => {
  it.each([
    {
      expected: true,
      lastLineEnds: true,
      name: "the marker on a line of its own",
      start: `#!/bin/sh\n${LAUNCHER_MARKER}\nexec node\n`,
    },
    {
      expected: true,
      lastLineEnds: true,
      name: "the marker as the last line, which ends there",
      start: `#!/bin/sh\n${LAUNCHER_MARKER}`,
    },
    {
      expected: false,
      lastLineEnds: false,
      name: "the marker as a last line the start cuts short",
      start: `#!/bin/sh\n${LAUNCHER_MARKER}`,
    },
    {
      expected: false,
      lastLineEnds: true,
      name: "the marker with a carriage return",
      start: `#!/bin/sh\r\n${LAUNCHER_MARKER}\r\n`,
    },
    {
      expected: false,
      lastLineEnds: true,
      name: "the marker inside a longer line",
      start: `#!/bin/sh\necho '${LAUNCHER_MARKER}'\n`,
    },
  ])("is $expected for $name", ({ expected, lastLineEnds, start }) => {
    expect(isMarked(start, lastLineEnds)).toBe(expected);
  });

  it("finds the marker on any line, and on the last one only when it ends", () => {
    fc.assert(
      fc.property(
        fc.array(oneLine),
        fc.nat(),
        fc.boolean(),
        (lines, at, lastLineEnds) => {
          const index = at % (lines.length + 1);
          const marked = lines.toSpliced(index, 0, LAUNCHER_MARKER);

          expect({
            marked: isMarked(marked.join("\n"), lastLineEnds),
            unmarked: isMarked(lines.join("\n"), true),
          }).toStrictEqual({
            marked: lastLineEnds || index < lines.length,
            unmarked: false,
          });
        }
      )
    );
  });
});
