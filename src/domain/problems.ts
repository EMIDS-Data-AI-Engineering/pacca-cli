import type { Branch } from "./branch.ts";
import type { Variant } from "./commands.ts";
import type { PathFault } from "./compose-check.ts";
import type { ExitStatus } from "./exit.ts";
import type { InstallKind, OutputDir, TomlFault } from "./recipes.ts";
import type { RepoName } from "./repos.ts";
import type {
  CheckId,
  MissingEnvFile,
  Page,
  ServiceStatus,
} from "./results.ts";
import type { Tool } from "./tools.ts";
import type { WorkspaceChoice, WorkspaceSource } from "./workspace.ts";

export type LockUnusableReason = "cannot-make" | "not-directory";

export type NodeReason =
  | { readonly kind: "missing" }
  | { readonly kind: "old"; readonly version: string };

export type SettingReason =
  | { readonly kind: "branch" }
  | { readonly kind: "compose-project" }
  | { readonly kind: "github-org" }
  | { readonly kind: "jobs" }
  | { readonly kind: "pair" }
  | { readonly kind: "pair-branch" }
  | { readonly kind: "not-named"; readonly repo: RepoName }
  | { readonly closest: string | null; readonly kind: "repo" }
  | { readonly kind: "zero-or-one" };

interface ConfigReasonFields {
  readonly "bad-value": {
    readonly expected: "absolute-path" | "branch";
    readonly json: string;
    readonly key: string;
  };
  readonly "not-json": NoFields;
  readonly "not-object": { readonly json: string };
  readonly unreadable: NoFields;
  readonly "unknown-key": { readonly json: string; readonly key: string };
}

type NoFields = object;

export type ConfigReasonKind = keyof ConfigReasonFields;

export type ConfigReason<Kind extends ConfigReasonKind = ConfigReasonKind> = {
  readonly [K in Kind]: { readonly kind: K } & ConfigReasonFields[K];
}[Kind];

interface ComposeReasonFields {
  readonly "bad-shape": { readonly file: string; readonly path: string };
  readonly missing: { readonly file: string };
  readonly "no-checkout": NoFields;
  readonly "not-json": { readonly file: string };
  readonly refused: {
    readonly exit: number | null;
    readonly file: string;
    readonly signal: string | null;
  };
}

export type ComposeReasonKind = keyof ComposeReasonFields;

export type ComposeReason<Kind extends ComposeReasonKind = ComposeReasonKind> =
  {
    readonly [K in Kind]: { readonly kind: K } & ComposeReasonFields[K];
  }[Kind];

interface CheckoutReasonFields {
  readonly "clone-on": { readonly on: string | null };
  readonly "no-branch": NoFields;
  readonly "no-clone": NoFields;
  readonly "worktree-gone": {
    readonly locked: boolean;
    readonly worktree: string;
  };
}

export type CheckoutReasonKind = keyof CheckoutReasonFields;

export type CheckoutReason<
  Kind extends CheckoutReasonKind = CheckoutReasonKind,
> = {
  readonly [K in Kind]: { readonly kind: K } & CheckoutReasonFields[K];
}[Kind];

interface BranchMissingReasonFields {
  readonly neither: { readonly fallback: Branch };
  readonly pinned: NoFields;
}

export type BranchMissingReasonKind = keyof BranchMissingReasonFields;

export type BranchMissingReason<
  Kind extends BranchMissingReasonKind = BranchMissingReasonKind,
> = {
  readonly [K in Kind]: { readonly kind: K } & BranchMissingReasonFields[K];
}[Kind];

interface CloneUnusableReasonFields {
  readonly "missing-branch": { readonly branch: Branch };
  readonly "not-repository": NoFields;
}

export type CloneUnusableReasonKind = keyof CloneUnusableReasonFields;

export type CloneUnusableReason<
  Kind extends CloneUnusableReasonKind = CloneUnusableReasonKind,
> = {
  readonly [K in Kind]: { readonly kind: K } & CloneUnusableReasonFields[K];
}[Kind];

interface MakeWorkspaceReasonFields {
  readonly failed: NoFields;
  readonly "not-directory": NoFields;
  readonly occupied: { readonly entries: readonly string[] };
}

export type MakeWorkspaceReasonKind = keyof MakeWorkspaceReasonFields;

export type MakeWorkspaceReason<
  Kind extends MakeWorkspaceReasonKind = MakeWorkspaceReasonKind,
> = {
  readonly [K in Kind]: { readonly kind: K } & MakeWorkspaceReasonFields[K];
}[Kind];

interface ServiceReasonFields {
  readonly "no-service": { readonly repo: RepoName };
  readonly several: {
    readonly built: readonly string[];
    readonly repo: RepoName;
  };
  readonly unknown: NoFields;
}

export type ServiceReasonKind = keyof ServiceReasonFields;

export type ServiceReason<Kind extends ServiceReasonKind = ServiceReasonKind> =
  {
    readonly [K in Kind]: { readonly kind: K } & ServiceReasonFields[K];
  }[Kind];

interface NotSyncedReasonFields {
  readonly never: NoFields;
  readonly some: { readonly repos: readonly [RepoName, ...RepoName[]] };
}

export type NotSyncedReasonKind = keyof NotSyncedReasonFields;

export type NotSyncedReason<
  Kind extends NotSyncedReasonKind = NotSyncedReasonKind,
> = {
  readonly [K in Kind]: { readonly kind: K } & NotSyncedReasonFields[K];
}[Kind];

interface SessionKeyReasonFields {
  readonly failed: {
    readonly exit: number | null;
    readonly signal: string | null;
    readonly tail: readonly string[];
  };
  readonly incomplete: { readonly missing: readonly string[] };
  readonly "no-script": NoFields;
}

export type SessionKeyReasonKind = keyof SessionKeyReasonFields;

export type SessionKeyReason<
  Kind extends SessionKeyReasonKind = SessionKeyReasonKind,
> = {
  readonly [K in Kind]: { readonly kind: K } & SessionKeyReasonFields[K];
}[Kind];

interface Ended {
  readonly exit: number | null;
  readonly signal: string | null;
  readonly tail: readonly string[];
}

/** The worktree whose migrations define a revision the database holds. */
export interface DefinedIn {
  readonly branch: string;
  readonly dir: string;
  readonly target: string | null;
}

export interface ProblemFields {
  readonly PACCA_BRANCH_MISSING: {
    readonly branch: Branch;
    readonly reason: BranchMissingReason;
    readonly repo: RepoName;
    readonly variant: Variant;
  };
  readonly PACCA_CANNOT_MAKE_WORKSPACE: {
    readonly dir: string;
    readonly from: WorkspaceSource;
    readonly reason: MakeWorkspaceReason;
  };
  readonly PACCA_CANNOT_WRITE: {
    readonly action: "remove" | "write";
    readonly dir: string;
    readonly file: string;
    readonly variant: Variant;
  };
  readonly PACCA_CLONE_UNUSABLE: {
    readonly dir: string;
    readonly reason: CloneUnusableReason;
    readonly repo: RepoName;
    readonly variant: Variant;
  };
  readonly PACCA_COMPOSE_FAILED: {
    readonly args: readonly string[];
    readonly exit: number | null;
    readonly signal: string | null;
    readonly tail: readonly string[];
    readonly variant: Variant;
  };
  readonly PACCA_COMPOSE_UNREADABLE: {
    readonly reason: ComposeReason;
    readonly variant: Variant;
  };
  readonly PACCA_COMPOSE_PATH_WRONG: {
    readonly fault: PathFault;
    readonly file: string;
    readonly readsVariables: boolean;
    readonly variant: Variant;
  };
  readonly PACCA_DATABASE_AHEAD: {
    readonly current: string | null;
    readonly database: {
      readonly service: string;
      readonly volumes: readonly string[];
    } | null;
    readonly defined: DefinedIn | null;
    readonly repo: RepoName | null;
    readonly revision: string;
    readonly service: string;
    readonly variant: Variant;
  };
  readonly PACCA_DATABASE_DID_NOT_START: Ended & {
    readonly service: string;
    readonly variant: Variant;
  };
  readonly PACCA_DOCKER_DAEMON_DOWN: { readonly variant: Variant };
  readonly PACCA_DOCTOR_FAILED: {
    readonly checks: readonly [CheckId, ...CheckId[]];
  };
  readonly PACCA_GIT_FAILED: {
    readonly args: readonly string[];
    readonly dir: string;
    readonly exit: number | null;
    readonly repo: RepoName;
    readonly signal: string | null;
    readonly tail: readonly string[];
    readonly variant: Variant;
  };
  readonly PACCA_GIT_NETWORK_FAILED: {
    readonly args: readonly string[];
    readonly dir: string;
    readonly exit: number | null;
    readonly repo: RepoName;
    readonly signal: string | null;
    readonly tail: readonly string[];
    readonly tries: number;
    readonly variant: Variant;
  };
  readonly PACCA_IMAGE_BUILD_FAILED: Ended & {
    readonly args: readonly string[];
    readonly variant: Variant;
  };
  readonly PACCA_INSTALL_FAILED: {
    readonly command: readonly string[];
    readonly exit: number | null;
    readonly kind: InstallKind;
    readonly repo: RepoName;
    readonly signal: string | null;
    readonly tail: readonly string[];
    readonly variant: Variant;
  };
  readonly PACCA_INVALID_CONFIG: {
    readonly file: string;
    readonly reason: ConfigReason;
  };
  readonly PACCA_INVALID_PYPROJECT: {
    readonly fault: TomlFault;
    readonly file: string;
    readonly repo: RepoName;
    readonly variant: Variant;
  };
  readonly PACCA_INVALID_SETTING: {
    readonly from: "flag" | "variable";
    readonly name: string;
    readonly reason: SettingReason;
    readonly value: string;
  };
  readonly PACCA_LAUNCHER_NOT_PACCAS: {
    readonly launcher: string;
    readonly variant: Variant;
  };
  readonly PACCA_LINK_BLOCKED: {
    readonly link: string;
    readonly variant: Variant;
  };
  readonly PACCA_LOCK_HELD: {
    readonly holder: number | null;
    readonly lock: string;
    readonly variant: Variant;
  };
  readonly PACCA_LOCK_UNUSABLE: {
    readonly lock: string;
    readonly reason: LockUnusableReason;
    readonly variant: Variant;
  };
  readonly PACCA_MIGRATION_FAILED: Ended & {
    readonly command: readonly string[];
    readonly service: string;
    readonly variant: Variant;
  };
  readonly PACCA_NO_CHECKOUT: {
    readonly branch: Branch;
    readonly dir: string;
    readonly reason: CheckoutReason;
    readonly repo: RepoName;
    readonly variant: Variant;
  };
  readonly PACCA_NOT_IGNORED: {
    readonly checkout: string;
    readonly dir: OutputDir;
    readonly repo: RepoName;
    readonly variant: Variant;
  };
  readonly PACCA_NOTHING_TO_STOP: {
    readonly reason: ComposeReason<"missing" | "no-checkout">;
    readonly workspace: string;
  };
  readonly PACCA_NOT_SYNCED: {
    readonly reason: NotSyncedReason;
    readonly variant: Variant;
    readonly workspace: string;
  };
  readonly PACCA_NODE_UNUSABLE: { readonly reason: NodeReason };
  readonly PACCA_NO_WORKSPACE: {
    readonly chosen: WorkspaceChoice | null;
    readonly cwd: string;
    readonly mayMake: boolean;
  };
  readonly PACCA_PAGE_SILENT: {
    readonly missingEnvFiles: readonly MissingEnvFile[];
    readonly pages: readonly [Page, ...Page[]];
    readonly tries: number;
    readonly variant: Variant;
  };
  readonly PACCA_SCHEMAS_FAILED: Ended & {
    readonly schemas: readonly string[];
    readonly service: string;
    readonly variant: Variant;
  };
  readonly PACCA_SERVICE_NOT_UP: Ended & {
    readonly missingEnvFiles: readonly MissingEnvFile[];
    readonly services: readonly ServiceStatus[];
    readonly variant: Variant;
  };
  readonly PACCA_SESSION_KEY_FAILED: {
    readonly reason: SessionKeyReason;
    readonly script: string;
    readonly variant: Variant;
  };
  readonly PACCA_TOOL_MISSING: {
    readonly repos: readonly RepoName[];
    readonly tool: Tool;
    readonly variant: Variant;
  };
  readonly PACCA_UNEXPECTED: { readonly cause: unknown };
  readonly PACCA_UNKNOWN_CHECKOUT_VARIABLE: {
    readonly file: string;
    readonly repo: string;
    readonly variable: string;
    readonly variant: Variant;
  };
  readonly PACCA_UNKNOWN_COMMAND: {
    readonly closest: string | null;
    readonly name: string;
  };
  readonly PACCA_UNKNOWN_REPO: {
    readonly closest: string | null;
    readonly name: string;
  };
  readonly PACCA_UNKNOWN_SERVICE: {
    readonly name: string;
    readonly reason: ServiceReason;
    readonly services: readonly string[];
  };
  readonly PACCA_UNSUPPORTED_PLATFORM: { readonly platform: "win32" };
  readonly PACCA_USAGE: {
    readonly command: string | null;
    readonly detail: string;
  };
}

export type ProblemCode = keyof ProblemFields;

export type Problem<Code extends ProblemCode = ProblemCode> = {
  readonly [C in Code]: {
    readonly cause?: unknown;
    readonly code: C;
  } & ProblemFields[C];
}[Code];

export const EXIT_STATUS_BY_CODE = {
  PACCA_BRANCH_MISSING: 1,
  PACCA_CANNOT_MAKE_WORKSPACE: 2,
  PACCA_CANNOT_WRITE: 1,
  PACCA_CLONE_UNUSABLE: 1,
  PACCA_COMPOSE_FAILED: 1,
  PACCA_COMPOSE_UNREADABLE: 1,
  PACCA_COMPOSE_PATH_WRONG: 1,
  PACCA_DATABASE_AHEAD: 1,
  PACCA_DATABASE_DID_NOT_START: 1,
  PACCA_DOCKER_DAEMON_DOWN: 1,
  PACCA_DOCTOR_FAILED: 1,
  PACCA_GIT_FAILED: 1,
  PACCA_GIT_NETWORK_FAILED: 1,
  PACCA_IMAGE_BUILD_FAILED: 1,
  PACCA_INSTALL_FAILED: 1,
  PACCA_INVALID_CONFIG: 2,
  PACCA_INVALID_PYPROJECT: 1,
  PACCA_INVALID_SETTING: 2,
  PACCA_LAUNCHER_NOT_PACCAS: 1,
  PACCA_LINK_BLOCKED: 1,
  PACCA_LOCK_HELD: 75,
  PACCA_LOCK_UNUSABLE: 1,
  PACCA_MIGRATION_FAILED: 1,
  PACCA_NO_CHECKOUT: 1,
  PACCA_NOT_IGNORED: 1,
  PACCA_NODE_UNUSABLE: 1,
  PACCA_NOTHING_TO_STOP: 1,
  PACCA_NOT_SYNCED: 1,
  PACCA_NO_WORKSPACE: 2,
  PACCA_PAGE_SILENT: 1,
  PACCA_SCHEMAS_FAILED: 1,
  PACCA_SERVICE_NOT_UP: 1,
  PACCA_SESSION_KEY_FAILED: 1,
  PACCA_TOOL_MISSING: 1,
  PACCA_UNEXPECTED: 1,
  PACCA_UNKNOWN_CHECKOUT_VARIABLE: 1,
  PACCA_UNKNOWN_COMMAND: 2,
  PACCA_UNKNOWN_REPO: 2,
  PACCA_UNKNOWN_SERVICE: 2,
  PACCA_UNSUPPORTED_PLATFORM: 1,
  PACCA_USAGE: 2,
} as const satisfies Record<ProblemCode, ExitStatus>;

export type Problems = readonly [Problem, ...Problem[]];

export class PaccaError extends Error {
  readonly problems: Problems;

  constructor(problems: Problems) {
    super(problems.map(({ code }) => code).join(", "));
    this.name = "PaccaError";
    this.problems = problems;
  }
}

export const exitStatusOf = (problems: Problems) =>
  Math.max(...problems.map(({ code }) => EXIT_STATUS_BY_CODE[code]));

/**
 * Gives a read's value, or the problems of the `PaccaError` it threw, so that
 * reads run side by side can each report theirs. Any other error goes on.
 */
export const settled = async <Value>(read: Promise<Value>) => {
  try {
    return { value: await read } as const;
  } catch (error) {
    if (error instanceof PaccaError) {
      return { problems: error.problems } as const;
    }

    throw error;
  }
};
