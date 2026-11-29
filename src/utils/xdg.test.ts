import * as fc from "fast-check";
import { describe, expect, it } from "vite-plus/test";

import { userDirs } from "./xdg.ts";

const segment = fc.oneof(fc.constantFrom("", ".", ".."), fc.string());
const segments = fc.array(segment).map((parts) => parts.join("/"));
const absolute = segments.map((dir) => `/${dir}`);
const relative = segments.filter((dir) => !dir.startsWith("/"));
const home = fc.string({ minLength: 1 });

const noOsHome = () => {
  throw new Error("the OS home was asked for");
};

describe(userDirs, () => {
  it("takes an absolute XDG_CONFIG_HOME as given", () => {
    fc.assert(
      fc.property(absolute, home, (XDG_CONFIG_HOME, HOME) => {
        expect(userDirs({ HOME, XDG_CONFIG_HOME }, noOsHome).configHome).toBe(
          XDG_CONFIG_HOME
        );
      })
    );
  });

  it("treats a relative or empty XDG_CONFIG_HOME as unset", () => {
    fc.assert(
      fc.property(relative, home, (XDG_CONFIG_HOME, HOME) => {
        expect(userDirs({ HOME, XDG_CONFIG_HOME }, noOsHome)).toStrictEqual(
          userDirs({ HOME }, noOsHome)
        );
      })
    );
  });

  it("puts config in ~/.config and executables in ~/.local/bin", () => {
    expect(userDirs({ HOME: "/home/u" }, noOsHome)).toStrictEqual({
      binHome: "/home/u/.local/bin",
      configHome: "/home/u/.config",
    });
  });

  it.each([{ HOME: "" }, {}])(
    "asks the OS for the home directory when HOME is %o",
    (env) => {
      expect(userDirs(env, () => "/Users/u").configHome).toBe(
        "/Users/u/.config"
      );
    }
  );
});
