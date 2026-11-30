import type { Styles } from "./styles.ts";

export const noteLine = (text: string, { yellow }: Styles) =>
  `${yellow("!")} ${text}\n`;
