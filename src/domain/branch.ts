import * as z from "zod";

const BRANCH_PATTERN =
  /^(?!-)(?!.*(?:\.\.|\/\/|@\{))[A-Za-z0-9._/+-]+(?<![./])$/u;

export const BranchSchema = z.string().regex(BRANCH_PATTERN).brand<"Branch">();

export type Branch = z.infer<typeof BranchSchema>;
