import { describe, expect, it } from "vite-plus/test";

import {
  alignRows,
  cell,
  choiceOf,
  durationOf,
  EMPTY_CELL,
  listOf,
  plural,
  shellCommand,
  shellWord,
} from "./format.ts";

describe(listOf, () => {
  it("joins with commas and a last 'and'", () => {
    expect([
      listOf(["a"]),
      listOf(["a", "b"]),
      listOf(["a", "b", "c"]),
    ]).toStrictEqual(["a", "a and b", "a, b, and c"]);
  });
});

describe(choiceOf, () => {
  it("joins with commas and a last 'or'", () => {
    expect([
      choiceOf(["a"]),
      choiceOf(["a", "b"]),
      choiceOf(["a", "b", "c"]),
    ]).toStrictEqual(["a", "a or b", "a, b, or c"]);
  });
});

describe(plural, () => {
  it("takes the singular for one and the plural otherwise", () => {
    expect(
      [0, 1, 2].map((count) => plural(count, "commit", "commits"))
    ).toStrictEqual(["0 commits", "1 commit", "2 commits"]);
  });
});

describe(shellWord, () => {
  it.each([
    { quoted: "feature/x", word: "feature/x" },
    { quoted: "/work/a-b_c.d", word: "/work/a-b_c.d" },
    { quoted: "''", word: "" },
    { quoted: "'/my work'", word: "/my work" },
    { quoted: String.raw`'it'\''s'`, word: "it's" },
    { quoted: "'~/work'", word: "~/work" },
    { quoted: "'$HOME'", word: "$HOME" },
  ])("gives $word to the shell as $quoted", ({ quoted, word }) => {
    expect(shellWord(word)).toBe(quoted);
  });
});

describe(shellCommand, () => {
  it("quotes each word and joins them with spaces", () => {
    expect(shellCommand(["pacca", "-C", "/my work", "up"])).toBe(
      "pacca -C '/my work' up"
    );
  });
});

describe(alignRows, () => {
  it("pads each column to its widest plain text, leaves styling out of the width, and trims each line's end", () => {
    const rows = [
      [cell("backend"), cell("running", "<green>running</green>"), EMPTY_CELL],
      [cell("synapse_backend"), cell("exited"), cell("1")],
      [cell("mail")],
    ];

    expect(alignRows(rows, (cells) => cells)).toStrictEqual([
      { row: rows[0], line: "backend          <green>running</green>" },
      { row: rows[1], line: "synapse_backend  exited   1" },
      { row: rows[2], line: "mail" },
    ]);
  });
});

describe(durationOf, () => {
  it.each([
    { ms: 0, shown: "0.0s" },
    { ms: 4200, shown: "4.2s" },
    { ms: 9949, shown: "9.9s" },
    { ms: 9950, shown: "10s" },
    { ms: 41_000, shown: "41s" },
    { ms: 59_499, shown: "59s" },
    { ms: 59_500, shown: "1m 00s" },
    { ms: 62_000, shown: "1m 02s" },
    { ms: 125_000, shown: "2m 05s" },
    { ms: 3_599_000, shown: "59m 59s" },
  ])("shows $ms ms as $shown", ({ ms, shown }) => {
    expect(durationOf(ms)).toBe(shown);
  });
});
