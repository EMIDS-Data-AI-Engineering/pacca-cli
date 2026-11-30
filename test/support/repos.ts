export const REPO_NAMES = [
  "pacca-control-plane",
  "pacca-infrastructure",
  "pacca-cortex-api",
  "pacca-cortex-ui",
  "pacca-synapse-api",
  "pacca-synapse-ui",
  "pacca-connector-work-items",
  "pacca-connector-code",
  "pacca-connector-notifications",
  "pacca-connector-inference",
  "pacca-requirements",
  "pacca-container-orchestrator",
  "pacca-agent-runner",
] as const;

export type TestRepo = (typeof REPO_NAMES)[number];
