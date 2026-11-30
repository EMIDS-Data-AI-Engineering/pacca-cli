const FINAL_FAILURES = [
  "Authentication failed",
  "Repository not found",
  "could not read Username",
  "could not read Password",
  "Permission denied",
  "terminal prompts disabled",
] as const;

/** Whether git's last lines show a failure that trying again cannot fix. */
export const cannotRetry = (tail: readonly string[]) =>
  tail.some((line) => FINAL_FAILURES.some((words) => line.includes(words)));

/**
 * What git said, on one line: each line it printed up to and including the
 * first `fatal:` line, leaving out blank lines and `hint:` lines. With no
 * `fatal:` line, it is the last line git printed.
 */
export const gitWords = (tail: readonly string[]) => {
  const said = tail.flatMap((line) => {
    const trimmed = line.trim();

    return trimmed === "" || trimmed.startsWith("hint:") ? [] : [trimmed];
  });

  const fatal = said.findIndex((line) => line.startsWith("fatal:"));

  return fatal === -1
    ? (said.at(-1) ?? "")
    : said.slice(0, fatal + 1).join(" ");
};
