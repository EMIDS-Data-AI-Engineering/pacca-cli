import { describe, expect, it } from "vite-plus/test";

import { userDirs } from "./xdg.ts";

describe(userDirs, () => {
  it("takes an absolute XDG_CONFIG_HOME", () => {
    expect(userDirs("/xdg", "/home/u").configHome).toBe("/xdg");
  });

  it("ignores a relative, empty or unset XDG_CONFIG_HOME", () => {
    for (const value of ["xdg", "", undefined]) {
      expect(userDirs(value, "/home/u").configHome).toBe("/home/u/.config");
    }
  });

  it("puts executables in ~/.local/bin", () => {
    expect(userDirs(undefined, "/home/u").binHome).toBe("/home/u/.local/bin");
  });
});
