import { describe, expect, it } from "vite-plus/test";

import { listOf, plural, shellCommand, shellWord } from "./format.ts";

describe(listOf, () => {
  it("joins with commas and a last 'and'", () => {
    expect([
      listOf(["a"]),
      listOf(["a", "b"]),
      listOf(["a", "b", "c"]),
    ]).toStrictEqual(["a", "a and b", "a, b, and c"]);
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
