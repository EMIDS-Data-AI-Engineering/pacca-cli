import { describe, expect, it } from "vite-plus/test";

import { inOrder } from "./in-order.ts";

describe(inOrder, () => {
  it("hands each row on once it and every row before it are done", () => {
    const emitted: string[] = [];

    const done = inOrder<string>(4, (row) => {
      emitted.push(row);
    });

    const seen = [2, 0, 3, 1].map((index) => {
      done(index, `row ${index}`);

      return [...emitted];
    });

    expect(seen).toStrictEqual([
      [],
      ["row 0"],
      ["row 0"],
      ["row 0", "row 1", "row 2", "row 3"],
    ]);
  });

  it.each([
    { given: [], index: -1, what: "before the first" },
    { given: [], index: 3, what: "past the last" },
    { given: [2], index: 2, what: "already waiting" },
    { given: [0], index: 0, what: "already handed on" },
  ])("refuses a row $what", ({ given, index }) => {
    const done = inOrder<number>(3, () => {});

    for (const each of given) {
      done(each, each);
    }

    expect(() => {
      done(index, index);
    }).toThrow(`row ${index} is not one that is still to come`);
  });
});
