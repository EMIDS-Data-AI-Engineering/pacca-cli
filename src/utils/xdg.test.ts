import { fc, test } from "@fast-check/vitest";
import { describe, expect, it } from "vite-plus/test";

import { userDirs } from "./xdg.ts";

const segment = fc.oneof(fc.constantFrom("", ".", ".."), fc.string());
const segments = fc.array(segment).map((parts) => parts.join("/"));
const absolute = segments.map((dir) => `/${dir}`);
const relative = segments.filter((dir) => !dir.startsWith("/"));

describe(userDirs, () => {
  test.prop([absolute, fc.string()])(
    "takes an absolute XDG_CONFIG_HOME as given",
    (configHome, home) => {
      expect(userDirs(configHome, home).configHome).toBe(configHome);
    }
  );

  test.prop([relative, fc.string()])(
    "treats a relative or empty XDG_CONFIG_HOME as unset",
    (configHome, home) => {
      expect(userDirs(configHome, home)).toStrictEqual(
        userDirs(undefined, home)
      );
    }
  );

  it("puts config in ~/.config and executables in ~/.local/bin", () => {
    expect(userDirs(undefined, "/home/u")).toStrictEqual({
      binHome: "/home/u/.local/bin",
      configHome: "/home/u/.config",
    });
  });
});
