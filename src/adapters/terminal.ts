import { styleText } from "node:util";

import { plainStyles } from "../domain/styles.ts";
import type { Styles } from "../domain/styles.ts";
import type { Host } from "./host.ts";

type Colour = "ansi16" | "ansi256" | "truecolor";

export type ColourLevel = Colour | "off";

const FORCED_LEVELS = new Map<string, ColourLevel>([
  ["0", "off"],
  ["false", "off"],
  ["2", "ansi256"],
  ["3", "truecolor"],
]);

const TRUECOLOR_TERMS = new Set(["24bit", "truecolor"]);

const TEAL_CODES: Readonly<Record<Colour, string>> = {
  ansi16: "36",
  ansi256: "38;5;30",
  truecolor: "38;2;8;145;132",
};

const advertisedLevel = (env: Host["env"]) => {
  if (TRUECOLOR_TERMS.has(env.COLORTERM ?? "")) {
    return "truecolor";
  }

  return (env.TERM ?? "").includes("256") ? "ansi256" : "ansi16";
};

export const colourLevel = (env: Host["env"], isTTY: boolean) => {
  if ((env.NO_COLOR ?? "") !== "") {
    return "off";
  }

  if (env.FORCE_COLOR !== undefined) {
    return FORCED_LEVELS.get(env.FORCE_COLOR) ?? advertisedLevel(env);
  }

  return isTTY && env.TERM !== "dumb" ? advertisedLevel(env) : "off";
};

const styled = (format: Parameters<typeof styleText>[0]) => (text: string) =>
  styleText(format, text, { validateStream: false });

export const stylesFor = (level: ColourLevel) =>
  level === "off"
    ? plainStyles
    : ({
        bold: styled("bold"),
        dim: styled("dim"),
        green: styled("green"),
        magenta: styled("magenta"),
        red: styled("red"),
        teal: (text) => `\u001B[${TEAL_CODES[level]}m${text}\u001B[39m`,
        yellow: styled("yellow"),
      } satisfies Styles);

export const hasColour = (
  env: Host["env"],
  { isTTY }: Pick<Host["stderr"], "isTTY">
) => colourLevel(env, isTTY) !== "off";

export const boldWhereColoured = styled("bold");

export const streamStyles = (
  env: Host["env"],
  { isTTY }: Pick<Host["stderr"], "isTTY">
) => stylesFor(colourLevel(env, isTTY));
