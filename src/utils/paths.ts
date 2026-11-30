import path from "node:path";

/**
 * An absolute path as a person reads it best: relative to `cwd` when that is
 * shorter, and absolute otherwise.
 */
export const shownPath = (file: string, cwd: string) => {
  const relative = path.relative(cwd, file);

  if (relative === "") {
    return ".";
  }

  return relative.length < file.length ? relative : file;
};
