export type Styles = Readonly<
  Record<
    "bold" | "dim" | "green" | "magenta" | "red" | "teal" | "yellow",
    (text: string) => string
  >
>;

export const unstyled = (text: string) => text;

export const plainStyles: Styles = {
  bold: unstyled,
  dim: unstyled,
  green: unstyled,
  magenta: unstyled,
  red: unstyled,
  teal: unstyled,
  yellow: unstyled,
};
