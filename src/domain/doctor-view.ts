import type { CheckStatus, DoctorResult } from "./results.ts";
import type { Styles } from "./styles.ts";

const MARKS = {
  fail: { mark: "✗", style: "red" },
  ok: { mark: "✓", style: "green" },
  skip: { mark: "-", style: "dim" },
  warn: { mark: "!", style: "yellow" },
} as const satisfies Record<
  CheckStatus,
  { readonly mark: string; readonly style: keyof Styles }
>;

export const renderDoctor = ({ checks }: DoctorResult, styles: Styles) => {
  const width = Math.max(0, ...checks.map(({ id }) => id.length));
  const under = " ".repeat(width + 4);

  return checks
    .flatMap(({ fix, id, status, summary }) => {
      const { mark, style } = MARKS[status];

      return [
        `${styles[style](mark)} ${id.padEnd(width)}  ${summary}`,
        ...(fix === null ? [] : [`${under}fix: ${fix}`]),
      ];
    })
    .map((line) => `${line}\n`)
    .join("");
};
