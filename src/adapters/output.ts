import { hasErrorCode } from "../utils/node-error.ts";
import type { Host } from "./host.ts";

export const onStdoutClosed = (
  stdout: Host["stdout"],
  listener: () => void
) => {
  stdout.on("error", (error) => {
    if (!hasErrorCode(error, "EPIPE")) {
      throw error;
    }

    listener();
  });
};
