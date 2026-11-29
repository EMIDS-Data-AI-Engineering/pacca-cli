import path from "node:path";

interface UserEnv {
  readonly HOME?: string | undefined;
  readonly XDG_CONFIG_HOME?: string | undefined;
}

export const userDirs = (
  { HOME, XDG_CONFIG_HOME }: UserEnv,
  osHome: () => string
) => {
  const home = HOME === undefined || HOME === "" ? osHome() : HOME;

  return {
    binHome: path.join(home, ".local", "bin"),
    configHome:
      XDG_CONFIG_HOME !== undefined && path.isAbsolute(XDG_CONFIG_HOME)
        ? XDG_CONFIG_HOME
        : path.join(home, ".config"),
  };
};
