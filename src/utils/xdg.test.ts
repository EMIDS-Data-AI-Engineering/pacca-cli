import * as fc from "fast-check";
import { describe, expect, it } from "vite-plus/test";

import { userDirs } from "./xdg.ts";

const segment = fc.oneof(fc.constantFrom("", ".", ".."), fc.string());
const segments = fc.array(segment).map((parts) => parts.join("/"));
const absolute = segments.map((dir) => `/${dir}`);
const relative = segments.filter((dir) => !dir.startsWith("/"));

describe(userDirs, () => {
  it("takes an absolute XDG_CONFIG_HOME as given", () => {
    fc.assert(
      fc.property(absolute, fc.string(), (configHome, home) => {
        expect(userDirs(configHome, home).configHome).toBe(configHome);
      })
    );
  });

  it("treats a relative or empty XDG_CONFIG_HOME as unset", () => {
    fc.assert(
      fc.property(relative, fc.string(), (configHome, home) => {
        expect(userDirs(configHome, home)).toStrictEqual(
          userDirs(undefined, home)
        );
      })
    );
  });

  it("puts config in ~/.config and executables in ~/.local/bin", () => {
    expect(userDirs(undefined, "/home/u")).toStrictEqual({
      binHome: "/home/u/.local/bin",
      configHome: "/home/u/.config",
    });
  });
});
