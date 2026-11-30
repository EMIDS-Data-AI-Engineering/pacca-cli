import { describe, expect, it } from "vite-plus/test";

import { BranchSchema } from "../domain/branch.ts";
import type { CommandName } from "../domain/commands.ts";
import { PaccaError } from "../domain/problems.ts";
import type { Problem } from "../domain/problems.ts";
import type { SavedSettings } from "../domain/settings.ts";
import type { WorkspaceLookup } from "../domain/workspace.ts";
import { COMMANDS } from "./commands.ts";
import type { Invocation } from "./commands.ts";
import { createProgram, prepare } from "./program.ts";

const SILENT = {
  colours: { stderr: false, stdout: false },
  stderr: { write: () => true },
  stdout: { write: () => true },
};

const invocationsOf = async (args: readonly string[]) => {
  const invocations: Invocation[] = [];

  await createProgram(SILENT, (invocation) => {
    invocations.push(invocation);
  }).parseAsync(args, { from: "user" });

  return invocations;
};

const runsOf = async (args: readonly string[]) => {
  const invocations = await invocationsOf(args);

  return invocations.map(({ command, globals }) => ({ command, globals }));
};

const BROKEN_CONFIG = {
  code: "PACCA_INVALID_CONFIG",
  file: "/home/u/.config/pacca/config.json",
  reason: { kind: "not-json" },
} satisfies Problem;

const IN_A_WORKSPACE: WorkspaceLookup = {
  chosen: { dir: "/work", from: "enclosing", state: "workspace" },
  cwd: "/work",
};

interface Given {
  readonly configProblems?: readonly Problem[];
  readonly env?: Readonly<Record<string, string>>;
  readonly saved?: SavedSettings;
  readonly workspace?: WorkspaceLookup;
}

const prepared = async (
  args: readonly string[],
  {
    configProblems = [],
    env = {},
    saved = {},
    workspace = IN_A_WORKSPACE,
  }: Given = {}
) => {
  const [invocation] = await invocationsOf(args);

  return prepare(invocation ?? expect.unreachable(), {
    config: { problems: configProblems, saved },
    env,
    workspace,
  });
};

const problemsOf = async (args: readonly string[], given: Given = {}) => {
  try {
    await prepared(args, given);
  } catch (error) {
    return error instanceof PaccaError ? error.problems : [error];
  }

  return [];
};

const ARGUMENTS: Readonly<Record<CommandName, readonly string[]>> = {
  compose: ["ps"],
  doctor: [],
  down: [],
  install: [],
  link: ["cortex-api", "dev"],
  logs: ["backend"],
  migrate: [],
  ps: [],
  setup: [],
  status: [],
  sync: [],
  up: [],
};

const WITH_REQUEST = new Set([
  "compose",
  "install",
  "link",
  "logs",
  "setup",
  "up",
]);

const TAKE_GLOBALS_ANYWHERE = Object.entries(ARGUMENTS)
  .filter(([command]) => command !== "compose")
  .map(([command, args]) => ({ args, command }));

describe("the example in each command's help", () => {
  it.each(
    Object.entries(COMMANDS).map(([command, { example }]) => ({
      command,
      example,
    }))
  )("$example runs $command", async ({ command, example }) => {
    const [, ...args] = example.split(" ");

    const runs = await runsOf(args);

    expect(runs.map((ran) => ran.command)).toStrictEqual([command]);
  });
});

describe("preparing a run", () => {
  it.each([
    { args: ["status", "cortx-api"] },
    { args: ["sync", "cortx-api"] },
    { args: ["install", "cortx-api"] },
    { args: ["install", "--remove", "cortx-api"] },
    { args: ["link", "cortx-api", "dev"] },
  ])("pacca $args stops on an unknown repository", async ({ args }) => {
    await expect(problemsOf(args)).resolves.toStrictEqual([
      { closest: "cortex-api", code: "PACCA_UNKNOWN_REPO", name: "cortx-api" },
    ]);
  });

  it("reports every bad argument, flag, and variable in one run", async () => {
    await expect(
      problemsOf(["sync", "xyzzy", "--jobs", "0", "--use", "cortx-api=dev"], {
        configProblems: [BROKEN_CONFIG],
        env: {
          PACCA_BRANCH: "-x",
          PACCA_JOBS: "33",
          PACCA_SKIP_RUNNER_IMAGE: "yes",
        },
      })
    ).resolves.toStrictEqual([
      { closest: null, code: "PACCA_UNKNOWN_REPO", name: "xyzzy" },
      {
        code: "PACCA_INVALID_SETTING",
        from: "variable",
        name: "PACCA_BRANCH",
        reason: { kind: "branch" },
        value: "-x",
      },
      {
        code: "PACCA_INVALID_SETTING",
        from: "flag",
        name: "--use",
        reason: { closest: "cortex-api", kind: "repo" },
        value: "cortx-api=dev",
      },
      {
        code: "PACCA_INVALID_SETTING",
        from: "variable",
        name: "PACCA_SKIP_RUNNER_IMAGE",
        reason: { kind: "zero-or-one" },
        value: "yes",
      },
      {
        code: "PACCA_INVALID_SETTING",
        from: "flag",
        name: "--jobs",
        reason: { kind: "jobs" },
        value: "0",
      },
      {
        code: "PACCA_INVALID_SETTING",
        from: "variable",
        name: "PACCA_JOBS",
        reason: { kind: "jobs" },
        value: "33",
      },
      BROKEN_CONFIG,
    ]);
  });

  it.each([{ args: ["doctor"] }, { args: ["setup", "--remove"] }])(
    "pacca $args runs with an invalid setting and an invalid config, and keeps both",
    async ({ args }) => {
      const { tolerated } = await prepared(args, {
        configProblems: [BROKEN_CONFIG],
        env: { PACCA_JOBS: "0" },
      });

      expect(tolerated).toStrictEqual([
        {
          code: "PACCA_INVALID_SETTING",
          from: "variable",
          name: "PACCA_JOBS",
          reason: { kind: "jobs" },
          value: "0",
        },
        BROKEN_CONFIG,
      ]);
    }
  );

  it("pacca setup runs with an invalid config, which it replaces", async () => {
    const { tolerated } = await prepared(["setup"], {
      configProblems: [BROKEN_CONFIG],
    });

    expect(tolerated).toStrictEqual([BROKEN_CONFIG]);
  });

  it.each([
    { args: ["status"] },
    { args: ["ps"] },
    { args: ["logs", "backend"] },
    { args: ["up"] },
    { args: ["up", "--sync"] },
    { args: ["sync"] },
    { args: ["link", "cortex-api", "dev"] },
    { args: ["install"] },
    { args: ["install", "--remove"] },
    { args: ["migrate"] },
    { args: ["down"] },
    { args: ["compose", "ps"] },
  ])("pacca $args stops on an invalid config", async ({ args }) => {
    await expect(
      problemsOf(args, { configProblems: [BROKEN_CONFIG] })
    ).resolves.toStrictEqual([BROKEN_CONFIG]);
  });

  it("takes the saved branch when no flag or variable gives one", async () => {
    const { settings } = await prepared(["status"], {
      saved: { branch: BranchSchema.parse("saved") },
    });

    expect(settings.branch).toBe("saved");
  });

  it.each([
    { args: ["status"] },
    { args: ["setup"] },
    { args: ["up"] },
    { args: ["up", "--sync"] },
  ])("pacca $args stops on an invalid setting", async ({ args }) => {
    await expect(
      problemsOf(args, { env: { PACCA_JOBS: "0" } })
    ).resolves.toHaveLength(1);
  });

  it.each([
    { args: ["sync", "--jobs", "0"] },
    { args: ["install", "--jobs", "0"] },
    { args: ["up", "--sync", "--jobs", "0"] },
  ])("pacca $args checks its --jobs", async ({ args }) => {
    await expect(problemsOf(args)).resolves.toStrictEqual([
      {
        code: "PACCA_INVALID_SETTING",
        from: "flag",
        name: "--jobs",
        reason: { kind: "jobs" },
        value: "0",
      },
    ]);
  });

  it.each([
    { args: ["sync", "--use", "cortex-api"] },
    { args: ["up", "--sync", "--use", "cortex-api"] },
  ])("pacca $args checks its --use", async ({ args }) => {
    await expect(problemsOf(args)).resolves.toStrictEqual([
      {
        code: "PACCA_INVALID_SETTING",
        from: "flag",
        name: "--use",
        reason: { kind: "pair" },
        value: "cortex-api",
      },
    ]);
  });

  it.each([
    { args: ["status"] },
    { args: ["ps"] },
    { args: ["logs", "backend"] },
    { args: ["compose", "ps"] },
    { args: ["up"] },
    { args: ["link", "cortex-api", "dev"] },
    { args: ["install"] },
    { args: ["migrate"] },
    { args: ["down"] },
    { args: ["setup"] },
  ])("pacca $args stops where there is no workspace", async ({ args }) => {
    await expect(
      problemsOf(args, { workspace: { chosen: null, cwd: "/home/u" } })
    ).resolves.toStrictEqual([
      {
        chosen: null,
        code: "PACCA_NO_WORKSPACE",
        cwd: "/home/u",
        mayMake: false,
      },
    ]);
  });

  it.each([{ args: ["doctor"] }, { args: ["setup", "--remove"] }])(
    "pacca $args runs where there is no workspace",
    async ({ args }) => {
      await expect(
        problemsOf(args, { workspace: { chosen: null, cwd: "/home/u" } })
      ).resolves.toStrictEqual([]);
    }
  );

  it.each([{ args: ["sync"] }, { args: ["up", "--sync"] }])(
    "pacca $args may make a workspace only in a directory -C names",
    async ({ args }) => {
      const where = async (chosen: WorkspaceLookup["chosen"]) =>
        await problemsOf(args, { workspace: { chosen, cwd: "/home/u" } });

      await expect(
        Promise.all([
          where({ dir: "/new", from: "flag", state: "missing" }),
          where(null),
        ])
      ).resolves.toStrictEqual([
        [],
        [
          {
            chosen: null,
            code: "PACCA_NO_WORKSPACE",
            cwd: "/home/u",
            mayMake: true,
          },
        ],
      ]);
    }
  );

  it("returns where it looked for the workspace and what it chose", async () => {
    const { workspace } = await prepared(["status"]);

    expect(workspace).toStrictEqual(IN_A_WORKSPACE);
  });

  it("checks setup's --branch and --fallback", async () => {
    await expect(
      problemsOf(["setup", "--branch", "a..b", "--fallback", "main"])
    ).resolves.toStrictEqual([
      {
        code: "PACCA_INVALID_SETTING",
        from: "flag",
        name: "--branch",
        reason: { kind: "branch" },
        value: "a..b",
      },
    ]);
  });
});

describe("the logs request", () => {
  it("holds the names, the tail, since, and follow", async () => {
    const [invocation] = await invocationsOf([
      "logs",
      "backend",
      "cortex-api",
      "--tail",
      "5",
      "--since",
      "10m",
      "--follow",
    ]);

    expect(invocation?.request).toStrictEqual({
      follow: true,
      names: ["backend", "cortex-api"],
      since: "10m",
      tail: 5,
    });
  });

  it("tails 100 lines from the start of the log, without following, by default", async () => {
    const [invocation] = await invocationsOf(["logs", "backend"]);

    expect(invocation?.request).toStrictEqual({
      follow: false,
      names: ["backend"],
      since: null,
      tail: 100,
    });
  });

  it("gives every command without a request of its own no request", async () => {
    const requests = await Promise.all(
      Object.entries(ARGUMENTS)
        .filter(([command]) => !WITH_REQUEST.has(command))
        .map(async ([command, args]) => {
          const [invocation] = await invocationsOf([command, ...args]);

          return invocation?.request;
        })
    );

    expect(requests.filter((request) => request !== null)).toStrictEqual([]);
  });
});

describe("the install request", () => {
  it.each([
    { args: ["install", "cortex-ui"], remove: false, variant: "install" },
    {
      args: ["install", "--remove", "cortex-ui"],
      remove: true,
      variant: "install --remove",
    },
  ])(
    "pacca $args asks for the $variant variant",
    async ({ args, remove, variant }) => {
      const [invocation] = await invocationsOf(args);

      expect({
        request: invocation?.request,
        variant: invocation?.variant,
      }).toStrictEqual({
        variant,
        request: { remove },
      });
    }
  );
});

describe("the setup request", () => {
  it.each([
    {
      args: ["setup"],
      request: { given: [], remove: false },
      variant: "setup",
    },
    {
      args: ["setup", "--fallback", "main"],
      request: { given: ["fallback"], remove: false },
      variant: "setup",
    },
    {
      args: ["setup", "--fallback", "main", "--branch", "feat"],
      request: { given: ["branch", "fallback"], remove: false },
      variant: "setup",
    },
    {
      args: ["setup", "--remove"],
      request: { remove: true },
      variant: "setup --remove",
    },
  ])(
    "pacca $args asks for the $variant variant with the flags it was given",
    async ({ args, request, variant }) => {
      const [invocation] = await invocationsOf(args);

      expect({
        request: invocation?.request,
        variant: invocation?.variant,
      }).toStrictEqual({ request, variant });
    }
  );
});

describe("the up request", () => {
  it.each([
    { args: ["up"], sync: false, variant: "up" },
    { args: ["up", "--sync", "--jobs", "2"], sync: true, variant: "up --sync" },
  ])(
    "pacca $args asks for the $variant variant",
    async ({ args, sync, variant }) => {
      const [invocation] = await invocationsOf(args);

      expect({
        request: invocation?.request,
        variant: invocation?.variant,
      }).toStrictEqual({ variant, request: { sync } });
    }
  );
});

describe("the compose request", () => {
  it("holds everything after compose, pacca's own options included, as compose's arguments", async () => {
    const [invocation] = await invocationsOf([
      "-q",
      "compose",
      "-C",
      "dir",
      "--json",
      "ps",
    ]);

    expect({
      globals: invocation?.globals,
      request: invocation?.request,
    }).toStrictEqual({
      globals: { json: false, quiet: true, workspace: null },
      request: {
        args: ["-C", "dir", "--json", "ps"],
        lock: true,
        needsDaemon: true,
      },
    });
  });

  it.each([
    { args: ["ps"], request: { args: ["ps"], lock: false, needsDaemon: true } },
    {
      args: ["--", "--help"],
      request: { args: ["--help"], lock: false, needsDaemon: false },
    },
    {
      args: ["--", "--", "up"],
      request: { args: ["--", "up"], lock: true, needsDaemon: true },
    },
    {
      args: ["--dry-run", "up", "--help"],
      request: {
        args: ["--dry-run", "up", "--help"],
        lock: true,
        needsDaemon: true,
      },
    },
  ])("reads pacca compose $args", async ({ args, request }) => {
    const [invocation] = await invocationsOf(["compose", ...args]);

    expect(invocation?.request).toStrictEqual(request);
  });
});

describe("the link request", () => {
  it("holds the branch, and passes the repository as typed", async () => {
    const [invocation] = await invocationsOf([
      "link",
      "cortex-api",
      "feature/x",
    ]);

    expect({
      repos: invocation?.repos,
      request: invocation?.request,
    }).toStrictEqual({
      repos: ["cortex-api"],
      request: { branch: "feature/x" },
    });
  });
});

describe("global options", () => {
  it.each(TAKE_GLOBALS_ANYWHERE)(
    "$command takes them before its name and after it",
    async ({ args, command }) => {
      const globals = { json: true, quiet: true, workspace: "dir" };

      await expect(
        runsOf(["--json", "-q", "-C", "dir", command, ...args])
      ).resolves.toStrictEqual([{ command, globals }]);
      await expect(
        runsOf([command, ...args, "--json", "-q", "-C", "dir"])
      ).resolves.toStrictEqual([{ command, globals }]);
    }
  );

  it("compose takes them before its name", async () => {
    await expect(
      runsOf(["-q", "-C", "dir", "compose", "ps"])
    ).resolves.toStrictEqual([
      {
        command: "compose",
        globals: { json: false, quiet: true, workspace: "dir" },
      },
    ]);
  });

  it("are off when not given", async () => {
    await expect(runsOf(["status"])).resolves.toStrictEqual([
      {
        command: "status",
        globals: { json: false, quiet: false, workspace: null },
      },
    ]);
  });

  it("take the value after the name when given on both sides", async () => {
    await expect(
      runsOf(["-C", "before", "status", "-C", "after"])
    ).resolves.toStrictEqual([
      {
        command: "status",
        globals: { json: false, quiet: false, workspace: "after" },
      },
    ]);
  });
});
