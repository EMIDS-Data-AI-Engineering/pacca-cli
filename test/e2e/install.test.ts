import { existsSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vite-plus/test";

import {
  installLog,
  makeWorkspaceSandbox,
  pacca,
  problemText,
  startPacca,
  toolsBin,
} from "../support/helpers.ts";
import type { Env, Sandbox } from "../support/helpers.ts";
import {
  installWorkspace,
  stampIn,
  timeless,
  toolCalls,
} from "../support/installs.ts";
import { napping, readState, STOPPING } from "../support/naps.ts";
import { REPO_NAMES } from "../support/repos.ts";
import type { TestRepo } from "../support/repos.ts";

const LOOKING = "==> [1/2] Looking at the checkouts\n";

const INSTALLING = "==> [2/2] Installing packages, 3 installs at a time\n";

const NODE_INSTALLED = "Node packages installed  <time>";

const PYTHON_INSTALLED = "Python packages installed  <time>";

const NODE_CURRENT = "Node packages up to date";

const PYTHON_CURRENT = "Python packages up to date";

const NOTHING = "nothing to install";

const NO_UV = "Python packages not installed: uv is not on PATH";

const NODE_22: Env = { PACCA_TEST_NODE_VERSION: "v22.12.0" };

const SHA256: unknown = expect.stringMatching(/^[\da-f]{64}$/u);

const ANY_MS: unknown = expect.any(Number);

const COMPLETE = { complete: true, fingerprint: SHA256 };

const rowsOf = (rows: readonly (readonly [TestRepo, string])[]) => {
  const width = Math.max(...rows.map(([repo]) => repo.length));

  return rows
    .map(([repo, text]) => `${repo.padEnd(width)}  ${text}\n`)
    .join("");
};

const checkoutOf = (
  checkouts: ReadonlyMap<TestRepo, string>,
  repo: TestRepo
) => {
  const dir = checkouts.get(repo);

  if (dir === undefined) {
    throw new Error(`${repo} has no checkout in this test`);
  }

  return dir;
};

const OUTPUT_DIRS = ["node_modules", ".venv"] as const;

const envelopeOf = (stdout: string) => {
  const envelope: unknown = JSON.parse(stdout);

  return envelope;
};

const outputsIn = (checkouts: ReadonlyMap<TestRepo, string>) =>
  REPO_NAMES.flatMap((repo) => {
    const dir = checkouts.get(repo);

    return dir === undefined
      ? []
      : OUTPUT_DIRS.flatMap((output) =>
          existsSync(path.join(dir, output)) ? [`${repo}/${output}`] : []
        );
  });

const forgetCalls = (sandbox: Sandbox) => {
  rmSync(installLog(sandbox), { force: true });
};

const NPM_CI = "npm ci";

const PYTHON_CALLS = {
  "pacca-connector-code": [
    "pacca-connector-code: uv venv --allow-existing <checkout>/.venv",
    "pacca-connector-code: uv pip install --python <checkout>/.venv/bin/python -e . -r pyproject.toml --all-extras",
  ],
  "pacca-cortex-api": [
    "pacca-cortex-api: uv venv --python 3.12 --allow-existing <checkout>/.venv",
    "pacca-cortex-api: uv pip install --python <checkout>/.venv/bin/python -r requirements.txt -r requirements-dev.txt",
  ],
} as const;

describe("install", () => {
  it("installs what each checkout declares, and nothing where a checkout declares nothing", () => {
    const { checkouts, sandbox } = installWorkspace();

    const { status, stderr, stdout } = pacca(["install"], {
      env: NODE_22,
      sandbox,
    });

    expect({
      status,
      calls: toolCalls(sandbox, checkouts),
      made: outputsIn(checkouts),
      headers: stderr.startsWith(`${LOOKING}${INSTALLING}`),
      stamps: [
        stampIn(checkoutOf(checkouts, "pacca-cortex-api"), ".venv"),
        stampIn(checkoutOf(checkouts, "pacca-cortex-ui"), "node_modules"),
        stampIn(checkoutOf(checkouts, "pacca-synapse-ui"), "node_modules"),
        stampIn(checkoutOf(checkouts, "pacca-connector-code"), ".venv"),
      ],
      stdout: timeless(stdout),
    }).toStrictEqual({
      calls: [
        "(cwd): node --version",
        ...PYTHON_CALLS["pacca-connector-code"],
        ...PYTHON_CALLS["pacca-cortex-api"],
        `pacca-cortex-ui: ${NPM_CI}`,
        `pacca-synapse-ui: ${NPM_CI}`,
      ].toSorted(),
      headers: true,
      made: [
        "pacca-cortex-api/.venv",
        "pacca-cortex-ui/node_modules",
        "pacca-synapse-ui/node_modules",
        "pacca-connector-code/.venv",
      ],
      stamps: [COMPLETE, COMPLETE, COMPLETE, COMPLETE],
      status: 0,
      stdout: rowsOf(
        REPO_NAMES.map((repo) => {
          if (repo === "pacca-cortex-api" || repo === "pacca-connector-code") {
            return [repo, PYTHON_INSTALLED];
          }

          return [
            repo,
            repo === "pacca-cortex-ui" || repo === "pacca-synapse-ui"
              ? NODE_INSTALLED
              : NOTHING,
          ];
        })
      ),
    });
  });

  it("streams each tool's output to stderr, leaving stdout to the rows", () => {
    const { sandbox } = installWorkspace(["pacca-synapse-ui"]);

    const { stderr, stdout } = pacca(["install", "synapse-ui"], {
      env: NODE_22,
      sandbox,
    });

    expect({
      stderr: stderr.split("\n").toSorted(),
      stdout: timeless(stdout),
    }).toStrictEqual({
      stderr: [
        "",
        LOOKING.trimEnd(),
        INSTALLING.trimEnd(),
        "added 1 package in 0.1s",
        "npm warn deprecated left-pad@1.3.0",
      ].toSorted(),
      stdout: rowsOf([["pacca-synapse-ui", NODE_INSTALLED]]),
    });
  });

  it("installs a repository named twice once", () => {
    const { checkouts, sandbox } = installWorkspace(["pacca-cortex-ui"]);

    const { status, stdout } = pacca(
      ["install", "cortex-ui", "pacca-cortex-ui"],
      {
        env: NODE_22,
        sandbox,
      }
    );

    expect({
      status,
      calls: toolCalls(sandbox, checkouts),
      stdout: timeless(stdout),
    }).toStrictEqual({
      calls: ["(cwd): node --version", `pacca-cortex-ui: ${NPM_CI}`],
      status: 0,
      stdout: rowsOf([["pacca-cortex-ui", NODE_INSTALLED]]),
    });
  });

  it("installs nothing on a second run, and reinstalls only the checkout whose lockfile changed", () => {
    const repos = [
      "pacca-cortex-api",
      "pacca-cortex-ui",
      "pacca-synapse-ui",
    ] as const;

    const { checkouts, sandbox } = installWorkspace(repos);
    const run = () => pacca(["install", ...repos], { env: NODE_22, sandbox });

    run();
    forgetCalls(sandbox);

    const again = run();
    const againCalls = toolCalls(sandbox, checkouts);

    writeFileSync(
      path.join(checkoutOf(checkouts, "pacca-synapse-ui"), "package-lock.json"),
      '{ "name": "synapse-ui", "lockfileVersion": 3, "packages": { "": {} } }\n'
    );
    forgetCalls(sandbox);

    const changed = run();

    expect({
      again: { calls: againCalls, status: again.status, stdout: again.stdout },
      changed: {
        calls: toolCalls(sandbox, checkouts),
        status: changed.status,
        stdout: timeless(changed.stdout),
      },
    }).toStrictEqual({
      again: {
        calls: [],
        status: 0,
        stdout: rowsOf([
          ["pacca-cortex-api", PYTHON_CURRENT],
          ["pacca-cortex-ui", NODE_CURRENT],
          ["pacca-synapse-ui", NODE_CURRENT],
        ]),
      },
      changed: {
        calls: ["(cwd): node --version", `pacca-synapse-ui: ${NPM_CI}`],
        status: 0,
        stdout: rowsOf([
          ["pacca-cortex-api", PYTHON_CURRENT],
          ["pacca-cortex-ui", NODE_CURRENT],
          ["pacca-synapse-ui", NODE_INSTALLED],
        ]),
      },
    });
  });

  it("gives a named repository that declares nothing the note that there is nothing to install", () => {
    const { checkouts, sandbox } = installWorkspace(["pacca-requirements"]);

    expect({
      ...pacca(["install", "requirements"], { sandbox }),
      calls: toolCalls(sandbox, checkouts),
    }).toStrictEqual({
      calls: [],
      status: 0,
      stderr: `${LOOKING}${INSTALLING}`,
      stdout: rowsOf([["pacca-requirements", NOTHING]]),
    });
  });

  it("shows the end of a failed install's output, still installs the other repositories, and leaves the failed one to run again", () => {
    const repos = [
      "pacca-cortex-api",
      "pacca-cortex-ui",
      "pacca-synapse-ui",
    ] as const;

    const { checkouts, sandbox } = installWorkspace(repos);
    const failing = checkoutOf(checkouts, "pacca-cortex-ui");

    const { status, stderr, stdout } = pacca(["install", ...repos], {
      sandbox,
      env: { ...NODE_22, PACCA_TEST_INSTALL_FAIL: "pacca-cortex-ui" },
    });

    const heading = "pacca-cortex-ui: the last lines of `npm ci`:\n";

    const tail = new Set(
      stderr
        .slice(stderr.indexOf(heading) + heading.length)
        .split("\n")
        .slice(0, 20)
    );

    expect({
      status,
      repeated:
        tail.has("npm error line 25") &&
        tail.has(`npm: giving up in ${failing}`),
      repeatedFrom: stderr.split(heading).length,
      shownOnce: stderr.split("npm error line 1\n").length,
      stamp: stampIn(failing, "node_modules"),
      stderrEnd: stderr.endsWith(
        problemText(
          "PACCA_INSTALL_FAILED",
          `pacca-cortex-ui: \`npm ci\` exited with status 1: npm: giving up in ${failing}`,
          "fix what npm reported above for pacca-cortex-ui, then run `pacca install pacca-cortex-ui`"
        )
      ),
      stdout: timeless(stdout),
    }).toStrictEqual({
      repeated: true,
      repeatedFrom: 2,
      shownOnce: 2,
      stamp: { ...COMPLETE, complete: false },
      status: 1,
      stderrEnd: true,
      stdout: rowsOf([
        ["pacca-cortex-api", PYTHON_INSTALLED],
        [
          "pacca-cortex-ui",
          "Node packages failed: `npm ci` exited with status 1",
        ],
        ["pacca-synapse-ui", NODE_INSTALLED],
      ]),
    });
  });

  it("leaves alone a .venv pacca did not make, and replaces a node_modules pacca did not make", () => {
    const { checkouts, sandbox } = installWorkspace([
      "pacca-cortex-api",
      "pacca-synapse-ui",
    ]);

    const api = checkoutOf(checkouts, "pacca-cortex-api");
    const ui = checkoutOf(checkouts, "pacca-synapse-ui");

    mkdirSync(path.join(api, ".venv"));
    writeFileSync(path.join(api, ".venv", "mine"), "\n");
    writeFileSync(path.join(ui, "pnpm-lock.yaml"), "lockfileVersion: '9.0'\n");
    mkdirSync(path.join(ui, "node_modules"));
    writeFileSync(path.join(ui, "node_modules", "old"), "\n");

    const { status, stdout } = pacca(["install"], { env: NODE_22, sandbox });

    expect({
      status,
      calls: toolCalls(sandbox, checkouts),
      kept: existsSync(path.join(api, ".venv", "mine")),
      keptStamp: stampIn(api, ".venv"),
      replaced: existsSync(path.join(ui, "node_modules", "old")),
      replacedStamp: stampIn(ui, "node_modules"),
      stdout: timeless(stdout),
    }).toStrictEqual({
      calls: [
        "(cwd): node --version",
        "pacca-synapse-ui: pnpm install --frozen-lockfile",
      ],
      kept: true,
      keptStamp: null,
      replaced: false,
      replacedStamp: COMPLETE,
      status: 0,
      stdout: rowsOf([
        [
          "pacca-cortex-api",
          "Python packages kept: .venv was not made by pacca, so it is left alone",
        ],
        ["pacca-synapse-ui", NODE_INSTALLED],
      ]),
    });
  });

  it("installs into an empty .venv that has no stamp, which holds nothing to keep", () => {
    const { checkouts, sandbox } = installWorkspace(["pacca-cortex-api"]);
    const api = checkoutOf(checkouts, "pacca-cortex-api");

    mkdirSync(path.join(api, ".venv"));

    const { status, stdout } = pacca(["install", "cortex-api"], { sandbox });

    expect({
      status,
      stamp: stampIn(api, ".venv"),
      stdout: timeless(stdout),
    }).toStrictEqual({
      stamp: COMPLETE,
      status: 0,
      stdout: rowsOf([["pacca-cortex-api", PYTHON_INSTALLED]]),
    });
  });

  it("empties a stale .venv before it installs again", () => {
    const { checkouts, sandbox } = installWorkspace(["pacca-cortex-api"]);
    const api = checkoutOf(checkouts, "pacca-cortex-api");

    pacca(["install", "cortex-api"], { sandbox });
    writeFileSync(path.join(api, ".venv", "leftover"), "\n");
    writeFileSync(path.join(api, "requirements.txt"), "fastapi==0.116.0\n");

    const { status } = pacca(["install", "cortex-api"], { sandbox });

    expect({
      status,
      leftover: existsSync(path.join(api, ".venv", "leftover")),
      stamp: stampIn(api, ".venv"),
    }).toStrictEqual({ leftover: false, stamp: COMPLETE, status: 0 });
  });

  it("refuses an output directory that git does not ignore, and installs nothing", () => {
    const { checkouts, sandbox } = installWorkspace([
      "pacca-cortex-ui",
      "pacca-synapse-ui",
    ]);

    const ui = checkoutOf(checkouts, "pacca-synapse-ui");

    writeFileSync(path.join(ui, ".gitignore"), "");

    expect({
      ...pacca(["install", "cortex-ui", "synapse-ui"], {
        env: NODE_22,
        sandbox,
      }),
      calls: toolCalls(sandbox, checkouts),
    }).toStrictEqual({
      calls: [],
      status: 1,
      stderr: `${LOOKING}${problemText(
        "PACCA_NOT_IGNORED",
        `pacca-synapse-ui: git does not ignore node_modules/ in '${ui}', so installing there would leave untracked files`,
        `add \`node_modules/\` to the .gitignore in '${ui}', or to git's info/exclude file, then run \`pacca install pacca-synapse-ui\``
      )}`,
      stdout: "",
    });
  });

  it("reports a pyproject.toml that is not TOML together with every other reason it cannot go ahead", () => {
    const { checkouts, sandbox } = installWorkspace([
      "pacca-synapse-ui",
      "pacca-requirements",
    ]);

    const ui = checkoutOf(checkouts, "pacca-synapse-ui");

    const pyproject = path.join(
      checkoutOf(checkouts, "pacca-requirements"),
      "pyproject.toml"
    );

    writeFileSync(path.join(ui, ".gitignore"), "");
    writeFileSync(pyproject, "[tool.ruff\nline-length = 88\n");

    const { status, stderr } = pacca(["install"], { env: NODE_22, sandbox });

    expect({
      status,
      codes: stderr.match(/^\[PACCA_\w+\]/gmu),
      named: stderr.includes(
        problemText(
          "PACCA_INVALID_PYPROJECT",
          `pacca-requirements: '${pyproject}' is not valid TOML: illegal character in key, at line 1, column 11`,
          `fix '${pyproject}', then run \`pacca install pacca-requirements\``
        )
      ),
    }).toStrictEqual({
      codes: ["[PACCA_INVALID_PYPROJECT]", "[PACCA_NOT_IGNORED]"],
      named: true,
      status: 1,
    });
  });

  it("stops when git cannot say whether an output directory is ignored", () => {
    const { checkouts, sandbox } = installWorkspace(["pacca-synapse-ui"]);

    const { status, stderr } = pacca(["install"], {
      sandbox,
      env: { ...NODE_22, PACCA_TEST_GIT_FAIL: "check-ignore" },
    });

    expect({
      status,
      calls: toolCalls(sandbox, checkouts),
      codes: stderr.match(/^\[PACCA_\w+\]/gmu),
    }).toStrictEqual({ calls: [], codes: ["[PACCA_GIT_FAILED]"], status: 1 });
  });

  it("reports a pyproject.toml that is not TOML when nothing is due", () => {
    const { checkouts, sandbox } = installWorkspace(["pacca-requirements"]);

    const pyproject = path.join(
      checkoutOf(checkouts, "pacca-requirements"),
      "pyproject.toml"
    );

    writeFileSync(pyproject, "[tool.ruff\nline-length = 88\n");

    expect(pacca(["install", "pacca-requirements"], { sandbox })).toStrictEqual(
      {
        status: 1,
        stderr: `${LOOKING}${problemText(
          "PACCA_INVALID_PYPROJECT",
          `pacca-requirements: '${pyproject}' is not valid TOML: illegal character in key, at line 1, column 11`,
          `fix '${pyproject}', then run \`pacca install pacca-requirements\``
        )}`,
        stdout: "",
      }
    );
  });

  it("names git and each repository with an install due when git is not on PATH", () => {
    const { checkouts, sandbox } = installWorkspace([
      "pacca-cortex-api",
      "pacca-synapse-ui",
    ]);

    expect({
      ...pacca(["install", "cortex-api", "synapse-ui"], {
        sandbox,
        env: { ...NODE_22, PATH: toolsBin(sandbox, ["git"]) },
      }),
      calls: toolCalls(sandbox, checkouts),
    }).toStrictEqual({
      calls: [],
      status: 1,
      stderr: `${LOOKING}${problemText(
        "PACCA_TOOL_MISSING",
        "git is not on PATH, and `pacca install` needs it for pacca-cortex-api and pacca-synapse-ui",
        "install git, then run `pacca install pacca-cortex-api pacca-synapse-ui`"
      )}`,
      stdout: "",
    });
  });

  it("removes with --remove only what pacca made, and says so for each repository", () => {
    const repos = [
      "pacca-cortex-api",
      "pacca-synapse-ui",
      "pacca-connector-code",
      "pacca-agent-runner",
    ] as const;

    const { checkouts, sandbox } = installWorkspace(repos);
    const code = checkoutOf(checkouts, "pacca-connector-code");

    pacca(["install", "cortex-api", "synapse-ui"], { env: NODE_22, sandbox });
    mkdirSync(path.join(code, ".venv"));
    writeFileSync(path.join(code, ".venv", "pyvenv.cfg"), "\n");

    const removed = pacca(["install", "--remove", ...repos], { sandbox });

    const again = pacca(["--json", "install", "--remove", "connector-code"], {
      sandbox,
    });

    expect({
      again: {
        status: again.status,
        stdout: envelopeOf(again.stdout),
      },
      left: outputsIn(checkouts),
      removed,
    }).toStrictEqual({
      again: {
        status: 0,
        stdout: {
          command: "install",
          ok: true,
          result: {
            repos: [
              { kept: [".venv"], removed: [], repo: "pacca-connector-code" },
            ],
          },
          schemaVersion: 1,
        },
      },
      left: ["pacca-connector-code/.venv"],
      removed: {
        status: 0,
        stderr: "==> Removing what install made\n",
        stdout: rowsOf([
          ["pacca-cortex-api", "removed .venv"],
          ["pacca-synapse-ui", "removed node_modules"],
          ["pacca-connector-code", ".venv: not made by pacca, left alone"],
          ["pacca-agent-runner", "nothing pacca installed is here"],
        ]),
      },
    });
  });

  it("tells a workspace that was never synced so", () => {
    const sandbox = makeWorkspaceSandbox();

    expect(pacca(["install"], { sandbox })).toStrictEqual({
      status: 1,
      stderr: `${LOOKING}${problemText(
        "PACCA_NOT_SYNCED",
        `no repository in the workspace '${sandbox.cwd}' has a checkout, so it was never synced`,
        "run `pacca sync`, then run `pacca install` again"
      )}`,
      stdout: "",
    });
  });

  it("refuses a named repository without a checkout, with the fix to sync it", () => {
    const { sandbox } = installWorkspace(["pacca-synapse-ui"]);

    expect(
      pacca(["install", "synapse-ui", "cortex-api"], { sandbox })
    ).toStrictEqual({
      status: 1,
      stderr: `${LOOKING}${problemText(
        "PACCA_NOT_SYNCED",
        `pacca-cortex-api has no checkout in the workspace '${sandbox.cwd}'`,
        "run `pacca sync pacca-cortex-api`, then run `pacca install` again"
      )}`,
      stdout: "",
    });
  });

  it("tells a workspace that is not there so", () => {
    const { sandbox } = installWorkspace(["pacca-synapse-ui"]);

    const { status, stderr } = pacca(["-C", "missing", "install"], { sandbox });

    expect({ status, code: stderr.match(/^\[PACCA_\w+\]/gmu) }).toStrictEqual({
      code: ["[PACCA_NO_WORKSPACE]"],
      status: 2,
    });
  });

  it("leaves out, with a note, each repository without a checkout when none is named", () => {
    const { sandbox } = installWorkspace(
      REPO_NAMES.filter(
        (repo) =>
          repo !== "pacca-infrastructure" && repo !== "pacca-agent-runner"
      )
    );

    const { status, stderr } = pacca(["install"], { env: NODE_22, sandbox });

    expect({
      status,
      noted: stderr.startsWith(
        `${LOOKING}! pacca-infrastructure and pacca-agent-runner have no checkout, so \`pacca install\` leaves them out\n${INSTALLING}`
      ),
    }).toStrictEqual({ noted: true, status: 0 });
  });

  it("needs uv only where a Python install is due", () => {
    const repos = ["pacca-cortex-api", "pacca-synapse-ui"] as const;
    const { checkouts, sandbox } = installWorkspace(repos);

    pacca(["install"], { env: NODE_22, sandbox });
    writeFileSync(
      path.join(checkoutOf(checkouts, "pacca-synapse-ui"), "package.json"),
      '{ "name": "synapse-ui", "private": true, "version": "1.0.0" }\n'
    );

    const { status, stdout } = pacca(["install"], {
      sandbox,
      env: { ...NODE_22, PATH: toolsBin(sandbox, ["uv"]) },
    });

    expect({ status, stdout: timeless(stdout) }).toStrictEqual({
      status: 0,
      stdout: rowsOf([
        ["pacca-cortex-api", PYTHON_CURRENT],
        ["pacca-synapse-ui", NODE_INSTALLED],
      ]),
    });
  });

  it("without npm, still installs the Python packages, and fails once, naming each repository that needs npm", () => {
    const { checkouts, sandbox } = installWorkspace([
      "pacca-cortex-api",
      "pacca-cortex-ui",
      "pacca-synapse-ui",
    ]);

    const { status, stderr, stdout } = pacca(
      ["install", "cortex-api", "cortex-ui", "synapse-ui"],
      { sandbox, env: { ...NODE_22, PATH: toolsBin(sandbox, ["npm"]) } }
    );

    expect({
      status,
      calls: toolCalls(sandbox, checkouts),
      stderrEnd: stderr.endsWith(
        problemText(
          "PACCA_TOOL_MISSING",
          "npm is not on PATH, and `pacca install` needs it for pacca-cortex-ui and pacca-synapse-ui",
          "install npm, then run `pacca install pacca-cortex-ui pacca-synapse-ui`"
        )
      ),
      stdout: timeless(stdout),
    }).toStrictEqual({
      calls: [
        "(cwd): node --version",
        ...PYTHON_CALLS["pacca-cortex-api"],
      ].toSorted(),
      status: 1,
      stderrEnd: true,
      stdout: rowsOf([
        ["pacca-cortex-api", PYTHON_INSTALLED],
        ["pacca-cortex-ui", "Node packages not installed: npm is not on PATH"],
        ["pacca-synapse-ui", "Node packages not installed: npm is not on PATH"],
      ]),
    });
  });

  it("without uv, still installs the UIs' Node packages, and fails once, naming every Python repository", () => {
    const repos = [
      "pacca-cortex-api",
      "pacca-cortex-ui",
      "pacca-synapse-ui",
      "pacca-connector-code",
    ] as const;

    const { checkouts, sandbox } = installWorkspace(repos);
    const env = { ...NODE_22, PATH: toolsBin(sandbox, ["uv"]) };

    const human = pacca(["install"], { env, sandbox });
    const humanCalls = toolCalls(sandbox, checkouts);
    const json = pacca(["--json", "install", "cortex-api"], { env, sandbox });

    expect({
      human: {
        calls: humanCalls,
        status: human.status,
        stderrEnd: human.stderr.endsWith(
          problemText(
            "PACCA_TOOL_MISSING",
            "uv is not on PATH, and `pacca install` needs it for pacca-cortex-api and pacca-connector-code",
            "install uv, then run `pacca install pacca-cortex-api pacca-connector-code`"
          )
        ),
        stdout: timeless(human.stdout),
      },
      json: { status: json.status, stdout: envelopeOf(json.stdout) },
    }).toStrictEqual({
      human: {
        calls: [
          "(cwd): node --version",
          `pacca-cortex-ui: ${NPM_CI}`,
          `pacca-synapse-ui: ${NPM_CI}`,
        ],
        status: 1,
        stderrEnd: true,
        stdout: rowsOf([
          ["pacca-cortex-api", NO_UV],
          ["pacca-cortex-ui", NODE_INSTALLED],
          ["pacca-synapse-ui", NODE_INSTALLED],
          ["pacca-connector-code", NO_UV],
        ]),
      },
      json: {
        status: 1,
        stdout: {
          command: "install",
          errors: [
            {
              code: "PACCA_TOOL_MISSING",
              fix: "install uv, then run `pacca install pacca-cortex-api`",
              message:
                "uv is not on PATH, and `pacca install` needs it for pacca-cortex-api",
            },
          ],
          ok: false,
          result: {
            repos: [
              {
                installs: [
                  {
                    kind: "python",
                    ms: null,
                    outcome: "toolMissing",
                    reason: "uv is not on PATH",
                    tool: "uv",
                  },
                ],
                repo: "pacca-cortex-api",
              },
            ],
          },
          schemaVersion: 1,
        },
      },
    });
  });

  it("gives each install's time in ms in its JSON result", () => {
    const { sandbox } = installWorkspace([
      "pacca-synapse-ui",
      "pacca-agent-runner",
    ]);

    const { status, stdout } = pacca(["--json", "install"], {
      env: NODE_22,
      sandbox,
    });

    expect({ status, envelope: envelopeOf(stdout) }).toStrictEqual({
      envelope: {
        command: "install",
        ok: true,
        result: {
          repos: [
            {
              installs: [
                {
                  kind: "node",
                  ms: ANY_MS,
                  outcome: "installed",
                  reason: null,
                  tool: "npm",
                },
              ],
              repo: "pacca-synapse-ui",
            },
            { installs: [], repo: "pacca-agent-runner" },
          ],
        },
        schemaVersion: 1,
      },
      status: 0,
    });
  });

  it.each([
    {
      name: "notes each UI whose image runs another Node major, from the Dockerfile or else .node-version",
      notes: [
        "! pacca-cortex-ui's image runs Node 22, but the node on PATH is Node 26, so packages built here may not match the image\n",
        "! pacca-synapse-ui's image runs Node 22, but the node on PATH is Node 26, so packages built here may not match the image\n",
      ],
      version: "v26.13.1",
    },
    {
      name: "notes nothing when the majors match",
      notes: [],
      version: "v22.3.0",
    },
  ])("$name", ({ notes, version }) => {
    const { sandbox } = installWorkspace([
      "pacca-cortex-ui",
      "pacca-synapse-ui",
    ]);

    const { stderr } = pacca(["install", "cortex-ui", "synapse-ui"], {
      sandbox,
      env: { PACCA_TEST_NODE_VERSION: version },
    });

    expect(
      stderr.startsWith(`${LOOKING}${notes.join("")}${INSTALLING}`)
    ).toBeTruthy();
  });

  it("notes only the UIs whose packages it installs", () => {
    const { checkouts, sandbox } = installWorkspace([
      "pacca-cortex-ui",
      "pacca-synapse-ui",
    ]);

    pacca(["install", "cortex-ui", "synapse-ui"], { env: NODE_22, sandbox });
    writeFileSync(
      path.join(checkoutOf(checkouts, "pacca-synapse-ui"), "package.json"),
      '{ "name": "synapse-ui", "private": true, "version": "1.0.0" }\n'
    );

    const { stderr } = pacca(["install", "cortex-ui", "synapse-ui"], {
      sandbox,
    });

    expect(stderr.split(INSTALLING)[0]).toBe(
      `${LOOKING}! pacca-synapse-ui's image runs Node 22, but the node on PATH is Node 26, so packages built here may not match the image\n`
    );
  });

  it("runs an install that was cut short again", async () => {
    const { checkouts, sandbox } = installWorkspace(["pacca-synapse-ui"]);
    const ui = checkoutOf(checkouts, "pacca-synapse-ui");

    const { child, finished } = startPacca(["install", "synapse-ui"], {
      sandbox,
      env: { ...NODE_22, PACCA_TEST_INSTALL_SLOW: "pacca-synapse-ui" },
    });

    await napping(sandbox, "install");
    child.kill("SIGTERM");

    const stopped = await finished;
    const cutShort = stampIn(ui, "node_modules");

    forgetCalls(sandbox);

    const again = pacca(["install", "synapse-ui"], { env: NODE_22, sandbox });

    expect({
      cutShort,
      stopped,
      again: {
        calls: toolCalls(sandbox, checkouts),
        status: again.status,
        stdout: timeless(again.stdout),
      },
      signals: readState(sandbox, "install", "signals"),
      stamp: stampIn(ui, "node_modules"),
    }).toStrictEqual({
      again: {
        calls: ["(cwd): node --version", `pacca-synapse-ui: ${NPM_CI}`],
        status: 0,
        stdout: rowsOf([["pacca-synapse-ui", NODE_INSTALLED]]),
      },
      cutShort: { ...COMPLETE, complete: false },
      signals: "TERM\n",
      stamp: COMPLETE,
      stopped: {
        status: 143,
        stderr: `${LOOKING}${INSTALLING}${STOPPING}`,
        stdout: "",
      },
    });
  });

  it("prefers a pnpm lockfile, and reinstalls a pnpm checkout when its pnpm-workspace.yaml changes", () => {
    const { checkouts, sandbox } = installWorkspace(["pacca-cortex-ui"]);
    const ui = checkoutOf(checkouts, "pacca-cortex-ui");
    const run = () => pacca(["install"], { env: NODE_22, sandbox });

    writeFileSync(path.join(ui, "pnpm-lock.yaml"), "lockfileVersion: '9.0'\n");

    const first = run();
    const firstCalls = toolCalls(sandbox, checkouts);

    forgetCalls(sandbox);
    run();
    const currentCalls = toolCalls(sandbox, checkouts);

    writeFileSync(path.join(ui, "pnpm-workspace.yaml"), "packages: []\n");
    forgetCalls(sandbox);

    const changed = run();

    expect({
      currentCalls,
      firstCalls,
      changed: {
        calls: toolCalls(sandbox, checkouts),
        stdout: timeless(changed.stdout),
      },
      first: timeless(first.stdout),
    }).toStrictEqual({
      changed: {
        calls: [
          "(cwd): node --version",
          "pacca-cortex-ui: pnpm install --frozen-lockfile",
        ],
        stdout: rowsOf([["pacca-cortex-ui", NODE_INSTALLED]]),
      },
      currentCalls: [],
      first: rowsOf([["pacca-cortex-ui", NODE_INSTALLED]]),
      firstCalls: [
        "(cwd): node --version",
        "pacca-cortex-ui: pnpm install --frozen-lockfile",
      ],
    });
  });

  it("says how many installs run at once", () => {
    const { sandbox } = installWorkspace(["pacca-agent-runner"]);

    const { stderr } = pacca(["install", "--jobs", "1", "agent-runner"], {
      sandbox,
    });

    expect(stderr).toBe(
      `${LOOKING}==> [2/2] Installing packages, 1 install at a time\n`
    );
  });
});
