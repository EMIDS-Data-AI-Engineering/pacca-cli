import type { Stack } from "./stack.ts";

export const SESSION_KEY_FILES = [
  ".env.session-signing",
  ".env.session-verify",
] as const;

interface KeyFile {
  readonly exists: boolean;
  readonly path: string;
}

export const sessionKeyNeed = (
  { services }: Stack,
  keys: readonly KeyFile[]
) => {
  const read = new Set(
    services.flatMap(({ envFiles }) => envFiles.map((file) => file.path))
  );

  if (!keys.some((key) => read.has(key.path))) {
    return { kind: "not-read" } as const;
  }

  const missing = keys.flatMap(({ exists, path }) => (exists ? [] : [path]));

  return missing.length === 0
    ? ({ kind: "present" } as const)
    : ({ missing, kind: "missing" } as const);
};
