#!/usr/bin/env node
import type { Host } from "./adapters/host.ts";
import { runCli } from "./cli/program.ts";

const host: Host = {
  args: process.argv.slice(2),
  cwd: process.cwd(),
  entry: import.meta.filename,
  env: { ...process.env },
  exit: (status) => process.exit(status),
  kill: (pid, signal) => {
    process.kill(pid, signal);
  },
  onStopSignal: (listener) => {
    process.on("SIGINT", () => {
      listener("SIGINT");
    });
    process.on("SIGTERM", () => {
      listener("SIGTERM");
    });
  },
  pid: process.pid,
  platform: process.platform,
  setExitStatus: (status) => {
    process.exitCode = status;
  },
  stderr: process.stderr,
  stdin: process.stdin,
  stdout: process.stdout,
};

await runCli(host, new URL("../docs/diagnostics.md", import.meta.url));
