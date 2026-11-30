import type { Writable } from "node:stream";

import { hasErrorCode } from "../utils/node-error.ts";

const rethrowUnlessReaderGone = (error: Error) => {
  if (!hasErrorCode(error, "EPIPE")) {
    throw error;
  }
};

type Pipe = Pick<Writable, "on" | "write">;

export const watchPipes = (
  { stderr, stdout }: { readonly stderr: Pipe; readonly stdout: Pipe },
  onStdoutClosed: () => void
) => {
  let open = true;

  stdout.on("error", (error) => {
    rethrowUnlessReaderGone(error);
    open = false;
    onStdoutClosed();
  });
  stderr.on("error", rethrowUnlessReaderGone);

  return {
    toStdout: (text: string) => {
      if (open) {
        stdout.write(text);
      }
    },
  };
};
