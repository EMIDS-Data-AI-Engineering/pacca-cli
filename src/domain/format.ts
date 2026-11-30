const CONJUNCTION = new Intl.ListFormat("en", { type: "conjunction" });

export const listOf = (items: readonly string[]) => CONJUNCTION.format(items);

export const plural = (count: number, one: string, other: string) =>
  `${count} ${count === 1 ? one : other}`;

const PLAIN_WORD = /^[\w%+,./:=@-]+$/u;

const QUOTED_QUOTE = String.raw`'\''`;

export const shellWord = (word: string) =>
  PLAIN_WORD.test(word) ? word : `'${word.replaceAll("'", QUOTED_QUOTE)}'`;

export const shellCommand = (words: readonly string[]) =>
  words.map(shellWord).join(" ");
