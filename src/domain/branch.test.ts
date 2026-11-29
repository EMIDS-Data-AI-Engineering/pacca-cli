import { describe, expect, it } from "vite-plus/test";

import { BranchSchema } from "./branch.ts";

describe("a branch name", () => {
  it.each([
    "dev",
    "main",
    "feature/login",
    "feature/compose-checkout-dirs",
    "release-1.2",
    "a+b",
    "x_y",
  ])("takes %s", (branch) => {
    expect(BranchSchema.safeParse(branch).success).toBeTruthy();
  });

  it.each([
    { branch: "-x", reason: "starts with -, which git reads as an option" },
    { branch: "a..b", reason: "holds .." },
    { branch: "a//b", reason: "holds //" },
    { branch: "a@{1}", reason: "holds @{" },
    { branch: "feature/", reason: "ends with /" },
    { branch: "v1.", reason: "ends with ." },
    { branch: "has space", reason: "holds a space" },
    { branch: "", reason: "is empty" },
    { branch: "a~1", reason: "holds ~" },
  ])("refuses '$branch', which $reason", ({ branch }) => {
    expect(BranchSchema.safeParse(branch).success).toBeFalsy();
  });
});
