export const hasErrorCode = (cause: unknown, code: string) =>
  cause instanceof Error && "code" in cause && cause.code === code;
