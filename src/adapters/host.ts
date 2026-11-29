export type StopSignal = "SIGINT" | "SIGTERM";

export interface Host {
  readonly args: readonly string[];
  readonly cwd: string;
  readonly env: Readonly<Record<string, string | undefined>>;
  readonly kill: (pid: number, signal: NodeJS.Signals | 0) => void;
  readonly onStopSignal: (listener: (signal: StopSignal) => void) => void;
  readonly pid: number;
  readonly platform: NodeJS.Platform;
  readonly setExitStatus: (status: number) => void;
  readonly stderr: NodeJS.WriteStream;
  readonly stdin: NodeJS.ReadStream;
  readonly stdout: NodeJS.WriteStream;
}
