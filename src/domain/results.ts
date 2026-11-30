import type { Branch } from "./branch.ts";
import type { Json } from "./envelope.ts";
import type { InstallKind, InstallTool, OutputDir } from "./recipes.ts";
import type { RepoName } from "./repos.ts";
import type { AppliedStopgap } from "./stopgaps.ts";

type Result<Published extends Json> = Published;

export type CheckId =
  | "config"
  | "docker"
  | "git"
  | "install-tools"
  | "launcher"
  | "lock"
  | "session-key-tools"
  | "settings"
  | "stack"
  | "workspace";

export type CheckStatus = "fail" | "ok" | "skip" | "warn";

export type Check =
  | {
      readonly id: CheckId;
      readonly status: "ok";
      readonly summary: string;
      readonly fix: null;
    }
  | {
      readonly id: CheckId;
      readonly status: Exclude<CheckStatus, "ok">;
      readonly summary: string;
      readonly fix: string;
    };

export type DoctorResult = Result<{ readonly checks: readonly Check[] }>;

export type Layout = "bare" | "clone";

export type Checkout = Result<{
  readonly dir: string;
  readonly branch: string | null;
  readonly sha: string | null;
  readonly state: "clean" | "dirty";
  readonly ahead: number | null;
  readonly behind: number | null;
}>;

export type GoneWorktree = Result<{
  readonly dir: string;
  readonly branch: string | null;
  readonly state: "gone";
}>;

export type Worktree = Checkout | GoneWorktree;

export type RepoStatus = Result<
  {
    readonly repo: RepoName;
    readonly layout: Layout | null;
    readonly others: readonly Worktree[];
  } & (
    | { readonly link: null; readonly running: null }
    | { readonly link: string; readonly running: Checkout | null }
  )
>;

export type Hint = Result<{
  readonly branch: string;
  readonly checkedOut: readonly RepoName[];
  readonly running: readonly RepoName[];
  readonly commands: readonly (readonly string[])[];
}>;

export type StatusResult = Result<{
  readonly workspace: string;
  readonly branch: Branch;
  readonly fallback: Branch;
  readonly repos: readonly RepoStatus[];
  readonly hints: readonly Hint[];
}>;

export type Health = "healthy" | "starting" | "unhealthy";

export type ServiceStatus = Result<{
  readonly name: string;
  readonly repo: RepoName | null;
  readonly state: string;
  readonly health: Health | null;
  readonly exitCode: number | null;
  readonly up: boolean;
}>;

export type Page = Result<{
  readonly label: string;
  readonly service: string;
  readonly url: string;
}>;

export type PageStatus = Result<Page & { readonly answers: boolean }>;

export type PsResult = Result<{
  readonly up: boolean;
  readonly services: readonly ServiceStatus[];
  readonly pages: readonly PageStatus[];
}>;

export type LogsResult = Result<{
  readonly services: readonly {
    readonly service: string;
    readonly lines: readonly string[];
  }[];
}>;

export type LinkResult = Result<{
  readonly repo: RepoName;
  readonly branch: Branch;
  readonly checkout: string;
  readonly link: string;
  readonly previousLink: string | null;
}>;

export type LeftCause = "diverged" | "uncommitted";

export type SyncHow =
  | { readonly kind: "fallback" }
  | { readonly kind: "left"; readonly cause: LeftCause }
  | { readonly kind: "pinned"; readonly onOrigin: boolean }
  | { readonly kind: "planned" };

export type SyncRow = Result<{
  readonly repo: RepoName;
  readonly branch: string | null;
  readonly sha: string | null;
  readonly how: SyncHow;
}>;

export type LeftRepo = Result<{
  readonly repo: RepoName;
  readonly cause: LeftCause;
  readonly branch: string | null;
  readonly target: Branch;
  readonly message: string;
}>;

export type SyncResult = Result<{
  readonly repos: readonly SyncRow[];
  readonly left: readonly LeftRepo[];
}>;

export type InstallEntry = Result<
  {
    readonly kind: InstallKind;
    readonly tool: InstallTool;
  } & (
    | { readonly outcome: "current"; readonly ms: null; readonly reason: null }
    | {
        readonly outcome: "failed" | "kept" | "toolMissing";
        readonly ms: null;
        readonly reason: string;
      }
    | {
        readonly outcome: "installed";
        readonly ms: number;
        readonly reason: null;
      }
  )
>;

export type InstallRow = Result<{
  readonly repo: RepoName;
  readonly installs: readonly InstallEntry[];
}>;

export type InstallResult = Result<{ readonly repos: readonly InstallRow[] }>;

export type RemoveRow = Result<{
  readonly repo: RepoName;
  readonly removed: readonly OutputDir[];
  readonly kept: readonly OutputDir[];
}>;

export type RemoveResult = Result<{ readonly repos: readonly RemoveRow[] }>;

export type MigrateResult = Result<{
  readonly databases: readonly {
    readonly service: string;
    readonly schemas: readonly string[];
  }[];
  readonly migrations: readonly {
    readonly service: string;
    readonly command: readonly string[];
    readonly ms: number;
  }[];
}>;

/** An env file the compose config reads that does not exist, and who reads it. */
export type MissingEnvFile = Result<{
  readonly file: string;
  readonly services: readonly string[];
}>;

export type UpResult = Result<{
  readonly tookMs: number;
  readonly pages: readonly Page[];
  readonly left: readonly LeftRepo[];
  readonly stopgaps: readonly AppliedStopgap[];
  readonly missingEnvFiles: readonly MissingEnvFile[];
  readonly hints: readonly Hint[];
}>;

export type DownResult = Result<{ readonly project: string }>;

export type SetupResult = Result<{
  readonly binOnPath: boolean;
  readonly branch: Branch | null;
  readonly configFile: string;
  readonly fallback: Branch | null;
  readonly launcher: string;
  readonly workspace: string;
}>;

export type SetupRemoveResult = Result<{
  readonly kept: readonly string[];
  readonly removed: readonly string[];
}>;
