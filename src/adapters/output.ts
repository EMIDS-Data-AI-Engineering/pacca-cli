import { hasErrorCode } from "../utils/node-error.ts";
import type { Host } from "./host.ts";

const rethrowUnlessReaderGone = (error: Error) => {
  if (!hasErrorCode(error, "EPIPE")) {
    throw error;
  }
};

export const watchPipes = (
  { stderr, stdout }: Pick<Host, "stderr" | "stdout">,
  onStdoutClosed: () => void
) => {
  stdout.on("error", (error) => {
    rethrowUnlessReaderGone(error);
    onStdoutClosed();
  });
  stderr.on("error", rethrowUnlessReaderGone);
};
