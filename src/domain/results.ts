import type { Json } from "./envelope.ts";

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
