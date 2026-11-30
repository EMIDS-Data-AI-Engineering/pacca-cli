import { describe, expect, it } from "vite-plus/test";

import { cannotRetry, gitWords } from "./git-words.ts";

const UNREACHABLE =
  "fatal: unable to access 'https://github.com/TestOrg/pacca-cortex-api.git/': Could not resolve host: github.com";

describe(cannotRetry, () => {
  it.each([
    "fatal: Authentication failed for 'https://github.com/x/y.git/'",
    "remote: Repository not found.",
    "fatal: could not read Username for 'https://github.com': terminal prompts disabled",
    "fatal: could not read Password for 'https://x@github.com': No such device",
    "git@github.com: Permission denied (publickey).",
    "fatal: terminal prompts disabled",
  ])("gives up on %s", (line) => {
    expect(cannotRetry(["Cloning into 'x'...", line])).toBeTruthy();
  });

  it("tries again when the remote could not be reached", () => {
    expect(cannotRetry([UNREACHABLE])).toBeFalsy();
  });

  it("matches the words exactly, in their case", () => {
    expect(cannotRetry(["fatal: repository not found"])).toBeFalsy();
  });
});

describe(gitWords, () => {
  it("gives a lone fatal line as it is", () => {
    expect(gitWords([UNREACHABLE, ""])).toBe(UNREACHABLE);
  });

  it("keeps the lines before the first fatal line, which often say why", () => {
    expect(
      gitWords([
        "git@github.com: Permission denied (publickey).",
        "fatal: Could not read from remote repository.",
        "",
        "Please make sure you have the correct access rights",
        "and the repository exists.",
      ])
    ).toBe(
      "git@github.com: Permission denied (publickey). fatal: Could not read from remote repository."
    );
  });

  it("leaves out git's hints", () => {
    expect(
      gitWords([
        "hint: Diverging branches can't be fast-forwarded, you need to either:",
        "hint:",
        "fatal: Not possible to fast-forward, aborting.",
      ])
    ).toBe("fatal: Not possible to fast-forward, aborting.");
  });

  it("gives the last line when there is no fatal line, and nothing for no lines", () => {
    expect({
      none: gitWords([]),
      some: gitWords(["error: one", "error: two", "  "]),
    }).toStrictEqual({ none: "", some: "error: two" });
  });
});
