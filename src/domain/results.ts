import type { Branch } from "./branch.ts";
import type { Json } from "./envelope.ts";
import type { RepoName } from "./repos.ts";

type Result<Published extends Json> = Published;

export type CheckId = "config" | "git" | "settings" | "workspace";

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
