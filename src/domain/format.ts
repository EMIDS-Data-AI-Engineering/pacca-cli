const MS_PER_TENTH = 100;

const TENTHS_PER_SECOND = 10;

const TENTHS_SHOWN_BELOW = 100;

const MS_PER_SECOND = 1000;

const MINUTE = 60;

/**
 * How long something took, such as `4.2s`, `41s`, or `1m 02s`. Tenths are
 * shown below 10 seconds, after rounding, so that 9.96 seconds reads `10s`.
 */
export const durationOf = (ms: number) => {
  const tenths = Math.round(ms / MS_PER_TENTH);

  if (tenths < TENTHS_SHOWN_BELOW) {
    return `${(tenths / TENTHS_PER_SECOND).toFixed(1)}s`;
  }

  const seconds = Math.round(ms / MS_PER_SECOND);

  return seconds < MINUTE
    ? `${seconds}s`
    : `${Math.floor(seconds / MINUTE)}m ${String(seconds % MINUTE).padStart(2, "0")}s`;
};

const CONJUNCTION = new Intl.ListFormat("en", { type: "conjunction" });

export const listOf = (items: readonly string[]) => CONJUNCTION.format(items);

const DISJUNCTION = new Intl.ListFormat("en", { type: "disjunction" });

export const choiceOf = (items: readonly string[]) => DISJUNCTION.format(items);

/** Each text on a line of its own. */
export const lines = (texts: readonly string[]) =>
  texts.map((text) => `${text}\n`).join("");

export const plural = (count: number, one: string, other: string) =>
  `${count} ${count === 1 ? one : other}`;

const PLAIN_WORD = /^[\w%+,./:=@-]+$/u;

const QUOTED_QUOTE = String.raw`'\''`;

/** The word in single quotes for sh, whatever it holds. */
export const quotedWord = (word: string) =>
  `'${word.replaceAll("'", QUOTED_QUOTE)}'`;

export const shellWord = (word: string) =>
  PLAIN_WORD.test(word) ? word : quotedWord(word);

export const shellCommand = (words: readonly string[]) =>
  words.map(shellWord).join(" ");

export interface Cell {
  readonly plain: string;
  readonly shown: string;
}

export const cell = (plain: string, shown = plain) =>
  ({ plain, shown }) satisfies Cell;

export const EMPTY_CELL = cell("");

const GAP = "  ";

export const alignRows = <Row>(
  rows: readonly Row[],
  cellsOf: (row: Row) => readonly Cell[]
) => {
  const columns = Math.max(0, ...rows.map((row) => cellsOf(row).length));

  const widths = Array.from({ length: columns }, (_, index) =>
    Math.max(0, ...rows.map((row) => cellsOf(row)[index]?.plain.length ?? 0))
  );

  return rows.map((row) => ({
    row,
    line: cellsOf(row)
      .map(
        ({ plain, shown }, index) =>
          `${shown}${" ".repeat((widths[index] ?? 0) - plain.length)}`
      )
      .join(GAP)
      .trimEnd(),
  }));
};

/** How a child ended, as `exited with status 1` or `was stopped by SIGTERM`. */
export const endingOf = ({
  exit,
  signal,
}: {
  readonly exit: number | null;
  readonly signal: string | null;
}) =>
  exit === null
    ? `was stopped by ${signal ?? "a signal"}`
    : `exited with status ${exit}`;
