import { describe, expect, it } from "vite-plus/test";

import { createCatalog, ENTRIES, toDiagnostic } from "./catalog.ts";

const catalog = createCatalog();

const breaksVoice = (text: string) =>
  /^\p{Lu}/u.test(text) || text.endsWith(".");

describe("catalog", () => {
  it.each(Object.values(ENTRIES))(
    "$example.code: why and fix start in lower case, with no full stop",
    ({ example }) => {
      const { fix = "", message } = toDiagnostic(catalog, example);

      expect([message, fix].filter(breaksVoice)).toStrictEqual([]);
    }
  );
});

describe("PACCA_GIT_FAILED", () => {
  const { example } = ENTRIES.PACCA_GIT_FAILED;
  const at = "in '/home/you/pacca/pacca-cortex-api/dev'";

  it.each([
    {
      change: { exit: null, signal: "SIGKILL" },
      message: `pacca-cortex-api: \`git status --porcelain=v2 --branch -z\` ${at} was stopped by SIGKILL: fatal: not a git repository (or any of the parent directories): .git`,
      name: "a signal stopped git",
    },
    {
      change: { tail: [] },
      message: `pacca-cortex-api: \`git status --porcelain=v2 --branch -z\` ${at} exited with status 128`,
      name: "git printed nothing",
    },
    {
      change: { tail: ["error: first", "  fatal: last  ", "", "   "] },
      message: `pacca-cortex-api: \`git status --porcelain=v2 --branch -z\` ${at} exited with status 128: fatal: last`,
      name: "git's output ends in blank lines",
    },
    {
      change: { args: ["log", "--format=%h %s"] },
      message: `pacca-cortex-api: \`git log '--format=%h %s'\` ${at} exited with status 128: fatal: not a git repository (or any of the parent directories): .git`,
      name: "an argument needs quoting",
    },
  ])(
    "names the call, how it ended, and git's last words when $name",
    ({ change, message }) => {
      expect(toDiagnostic(catalog, { ...example, ...change }).message).toBe(
        message
      );
    }
  );
});

describe("PACCA_COMPOSE_UNREADABLE", () => {
  const file = "/w/pacca-control-plane/dev/docker-compose.yml";

  it.each([
    {
      fix: "run `pacca sync pacca-control-plane`, then run `pacca ps` again",
      reason: { kind: "no-checkout" },
      why: "pacca-control-plane has no checkout, so there is no compose file to read",
    },
    {
      fix: "link pacca-control-plane to a branch whose checkout has docker-compose.yml with `pacca link pacca-control-plane <branch>`, then run `pacca ps` again",
      reason: { file, kind: "missing" },
      why: `pacca-control-plane's checkout has no compose file '${file}'`,
    },
    {
      fix: "fix the compose file as compose's message above says, then run `pacca ps` again",
      reason: { file, exit: null, kind: "refused", signal: "SIGTERM" },
      why: `compose cannot read '${file}': \`docker compose config\` was stopped by SIGTERM`,
    },
    {
      fix: "check that `docker compose version` reports version 2 or later, then run `pacca ps` again",
      reason: { file, kind: "not-json" },
      why: `\`docker compose config --format json\` printed something other than JSON for '${file}'`,
    },
    {
      fix: "report it as a bug in pacca, with what `docker compose version` prints",
      reason: { file, kind: "bad-shape", path: "services.mail.ports.0" },
      why: `the compose config of '${file}' has 'services.mail.ports.0' in a form pacca does not read`,
    },
    {
      fix: "report it as a bug in pacca, with what `docker compose version` prints",
      reason: { file, kind: "bad-shape", path: "" },
      why: `the compose config of '${file}' is not in the form pacca reads`,
    },
  ] as const)(
    "says why and what to do for $reason.kind",
    ({ fix, reason, why }) => {
      const diagnostic = toDiagnostic(catalog, {
        reason,
        code: "PACCA_COMPOSE_UNREADABLE",
        variant: "ps",
      });

      expect({ fix: diagnostic.fix, why: diagnostic.message }).toStrictEqual({
        fix,
        why,
      });
    }
  );
});

describe("PACCA_UNKNOWN_SERVICE", () => {
  const SERVICES = ["backend", "frontend", "mail"];

  it.each([
    {
      fix: "name one of the compose file's services: backend, frontend, and mail",
      name: "backnd",
      reason: { kind: "unknown" },
      services: SERVICES,
      why: "unknown service 'backnd'",
    },
    {
      fix: "name one of the compose file's services: backend, frontend, and mail",
      name: "infrastructure",
      reason: { kind: "no-service", repo: "pacca-infrastructure" },
      services: SERVICES,
      why: "no service in the compose file builds from pacca-infrastructure",
    },
    {
      fix: "name one of them: worker or synapse_backend",
      name: "synapse-api",
      reason: {
        built: ["worker", "synapse_backend"],
        kind: "several",
        repo: "pacca-synapse-api",
      },
      services: SERVICES,
      why: "several services build from pacca-synapse-api: worker and synapse_backend",
    },
    {
      fix: "add a service to pacca-control-plane's compose file",
      name: "backend",
      reason: { kind: "unknown" },
      services: [],
      why: "unknown service 'backend'",
    },
  ] as const)(
    "says why and what to do for $reason.kind with $services.length services",
    ({ fix, name, reason, services: known, why }) => {
      const diagnostic = toDiagnostic(catalog, {
        name,
        reason,
        code: "PACCA_UNKNOWN_SERVICE",
        services: known,
      });

      expect({ fix: diagnostic.fix, why: diagnostic.message }).toStrictEqual({
        fix,
        why,
      });
    }
  );
});

describe("PACCA_TOOL_MISSING", () => {
  it.each([
    {
      fix: "install git, then run `pacca status` again",
      tool: "git",
      variant: "status",
      why: "git is not on PATH, and `pacca status` needs it",
    },
    {
      fix: "install Docker Desktop or Docker Engine, then run `pacca ps` again",
      tool: "docker",
      variant: "ps",
      why: "docker is not on PATH, and `pacca ps` needs it",
    },
    {
      fix: "install the Docker Compose plugin, then run `pacca logs` again",
      tool: "docker compose",
      variant: "logs",
      why: "docker has no compose plugin of version 2 or later, and `pacca logs` needs it",
    },
  ] as const)(
    "names what to install for $tool",
    ({ fix, tool, variant, why }) => {
      const diagnostic = toDiagnostic(catalog, {
        tool,
        variant,
        code: "PACCA_TOOL_MISSING",
      });

      expect({ fix: diagnostic.fix, why: diagnostic.message }).toStrictEqual({
        fix,
        why,
      });
    }
  );
});
