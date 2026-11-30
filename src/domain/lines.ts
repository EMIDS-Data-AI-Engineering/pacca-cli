import type { Styles } from "./styles.ts";

/**
 * A step header, `==> [2/8] Building the images`, with the count only when the
 * command has more than one step.
 */
export const stepHeader = (
  { count, index, title }: { count: number; index: number; title: string },
  { teal }: Styles
) =>
  [teal("==>"), ...(count > 1 ? [`[${index}/${count}]`] : []), title]
    .join(" ")
    .concat("\n");

export const noteLine = (text: string, { yellow }: Styles) =>
  `${yellow("!")} ${text}\n`;

export const doneLine = (text: string, { green }: Styles) =>
  `${green("✓")} ${text}\n`;
