import path from "node:path";

export const userDirs = (
  configHomeVariable: string | undefined,
  home: string
) => ({
  binHome: path.join(home, ".local", "bin"),
  configHome:
    configHomeVariable !== undefined && path.isAbsolute(configHomeVariable)
      ? configHomeVariable
      : path.join(home, ".config"),
});
