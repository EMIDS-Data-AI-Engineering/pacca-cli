import { setTimeout as sleep } from "node:timers/promises";

import { aliveBy, takeLock } from "../../../src/adapters/lock.ts";
import { PaccaError } from "../../../src/domain/problems.ts";

const [workspace = "", startAt = "0", holdMs = "0"] = process.argv.slice(2);

await sleep(Math.max(0, Number(startAt) - Date.now()));

try {
  const lock = takeLock({
    workspace,
    isAlive: aliveBy((pid, signal) => {
      process.kill(pid, signal);
    }),
    pid: process.pid,
    variant: "up",
  });

  process.stdout.write(`took ${lock.cleared?.kind ?? "free"}\n`);
  await sleep(Number(holdMs));
  lock.release();
} catch (error) {
  if (!(error instanceof PaccaError)) {
    throw error;
  }

  process.stdout.write(`refused ${error.problems[0].code}\n`);
}
