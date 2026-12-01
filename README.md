# pacca

pacca sets up and runs the Pacca local stack. It clones and updates the 13 Pacca repositories, decides which checkout of each one the stack runs, installs their packages for work outside the containers, migrates the databases, and starts the stack with `docker compose`.

## What pacca needs

- Node 26 or later. An older Node cannot run `src/main.ts`.
- macOS or Linux. On Windows, run pacca inside WSL 2. On Windows itself, every command stops with `PACCA_UNSUPPORTED_PLATFORM`.
- git, for `status`, `sync`, `link`, `install`, and `up --sync`.
- Docker with its daemon running and the `docker compose` plugin at version 2 or later, for `ps`, `logs`, `compose`, `up`, `migrate`, and `down`.
- `openssl` and `python3`, only when `up` or `migrate` must make the session key.
- npm, pnpm, and uv, only for the installs that use them.

`pacca doctor` checks all of these at once.

## Start pacca

Install pacca's own packages from this directory, once and again after each pull. Use pnpm 12. `package.json` names version 12.23.0 in `devEngines`:

```sh
pnpm install --frozen-lockfile
```

Then run pacca with Node:

```sh
node src/main.ts --help
```

Or build `dist/main.mjs` and run that:

```sh
vp pack
node dist/main.mjs --help
```

To run `pacca` from any directory, run `setup` once inside the workspace:

```sh
node src/main.ts setup
```

`setup` saves the workspace in the config file and writes the launcher `~/.local/bin/pacca`. The launcher runs the entry file that ran `setup` with the `node` that PATH finds. When that `node` is missing or older than 26, the launcher prints `PACCA_NODE_UNUSABLE` and exits 1. `setup` notes when `~/.local/bin` is not on PATH. `pacca setup --remove` takes the launcher and the config file away.

## Remove pacca

Run these in order. Steps 1 to 3 run pacca, so delete this directory last. If you never ran `setup`, use `node src/main.ts` in place of `pacca` and skip step 3.

1. Stop the stack. Its volumes, and so the database, are kept:

   ```sh
   pacca down
   ```

2. Remove the packages that `pacca install` put in the checkouts. Only a `node_modules/` or `.venv/` whose stamp shows pacca made it is removed:

   ```sh
   pacca install --remove
   ```

3. Remove the launcher `~/.local/bin/pacca` and the config file. The config directory goes too when it is then empty. A `~/.local/bin/pacca` that `setup` did not write stays, and `setup --remove` says so:

   ```sh
   pacca setup --remove
   ```

4. Delete this directory. No pacca command removes the workspace's `.pacca/` directory, so delete it by hand if you no longer use the workspace. `sync` also writes a `.ignore` file when the workspace has none. Check whether the `.ignore` is yours before you delete it.

## Bring the stack up for the first time

1. Clone every repository into a new workspace:

   ```sh
   node src/main.ts -C ~/dev/pacca sync
   ```

2. Save that workspace and write the launcher:

   ```sh
   node src/main.ts -C ~/dev/pacca setup
   ```

3. Check what pacca needs:

   ```sh
   pacca doctor
   ```

4. Build, migrate, and start the stack:

   ```sh
   pacca up
   ```

`up` prints each page's address once it answers. `pacca ps` shows the stack later, and `pacca down` stops it and keeps the database.

## Commands

| Command | What it does | Takes the lock |
| --- | --- | --- |
| `status [repo...]` | Shows where each link points and the state of every worktree. Never contacts origin. | no |
| `ps` | Shows each service's state and health, and whether each page answers. | no |
| `logs <service-or-repo>...` | Shows the end of each named service's log. `--tail`, `--since`, `--follow`. | no |
| `doctor` | Checks everything pacca needs, all at once. Runs with a broken config. | no |
| `up` | Checks, syncs with `--sync`, builds, migrates, starts the stack, and waits for its pages. | yes |
| `sync [repo...]` | Clones or updates repositories and points their links. `--use repo=branch`, `--jobs`. | yes |
| `link <repo> <branch>` | Points one link at the checkout of a branch. Never contacts origin. | yes |
| `install [repo...]` | Installs each checkout's Node and Python packages. `--remove` takes them away. | yes |
| `migrate` | Brings every database schema up to date, and starts only the database. | yes |
| `down` | Stops the stack. Volumes are kept, so the database survives. | yes |
| `setup` | Saves the workspace and writes the launcher. | no |
| `compose [--] <args...>` | Runs `docker compose` on this stack. | most subcommands |

A repository is named in full, such as `pacca-cortex-api`, or without its `pacca-` prefix, such as `cortex-api`. `pacca help <command>` and `pacca <command> --help` show one command's options, what it changes, and an example. `pacca --help` lists the repositories, the variables, and the exit statuses.

`pacca compose` takes the lock unless its subcommand is `config`, `events`, `exec`, `images`, `logs`, `ls`, `port`, `ps`, `top`, or `version`. Its output passes through unchanged, so it can show secrets.

## The workspace

A workspace is a directory that holds `.pacca/checkouts/`, or that holds a directory named after a repository with a `.git` inside it. pacca takes the first of these:

1. the directory that `-C <dir>` or `--workspace <dir>` names
2. `PACCA_WORKSPACE`
3. the nearest workspace at or above the current directory
4. the workspace that `pacca setup` saved

A repository directory is a plain clone, or a bare repository (`.bare/`) whose checkouts are worktrees beside it, such as `pacca-cortex-api/dev/`.

pacca keeps its own state in the workspace:

| Path | What it is |
| --- | --- |
| `.pacca/checkouts/<repo>` | The link: a symlink to the checkout the stack runs for that repository. It is relative when the checkout is inside the workspace. |
| `.pacca/lock/` | The workspace lock, with the owner's pid in `pid`. |
| `.pacca/override.json` | The compose override that applies the stopgaps. It is there only while a stopgap applies. |
| `.ignore` | Written by `sync` when it is missing, so that rg and fd skip `.bare/` and `.git`. |

`sync` and `up --sync` make a new workspace only in a directory that `-C` or `PACCA_WORKSPACE` names. That directory must be missing, empty, a workspace, or one that a first sync left.

## Settings

A value comes from the first of these that gives it: a flag, a variable, the saved config, the default. A variable set to an empty string counts as unset. pacca checks every flag, variable, and saved value before it changes anything, and reports every problem in one run with exit 2.

| Variable | Default | Meaning |
| --- | --- | --- |
| `PACCA_WORKSPACE` | none | the workspace, after `-C` |
| `PACCA_BRANCH` | `dev` | the branch to run |
| `PACCA_FALLBACK_BRANCH` | `main` | the branch to run where origin has no `PACCA_BRANCH` |
| `PACCA_USE` | none | `'repo=branch ...'`, the same as one `--use` per pair. A `--use` for the same repository wins. |
| `PACCA_GITHUB_ORG` | `EMIDS-Data-AI-Engineering` | the GitHub organisation to clone from |
| `PACCA_SKIP_RUNNER_IMAGE` | `0` | `1` skips the agent runner image |
| `PACCA_JOBS` | 8 to fetch, 3 to install | how many repositories to fetch, or installs to run, at once: 1 to 32. `--jobs` wins. |
| `COMPOSE_PROJECT_NAME` | `pacca-control-plane` | the compose project |

The config file is `$XDG_CONFIG_HOME/pacca/config.json` when `XDG_CONFIG_HOME` is an absolute path, and `~/.config/pacca/config.json` otherwise, on macOS too. It holds `workspace`, `branch`, and `fallback`, each optional. Only `pacca setup` writes it, and only from its own flags, never from a variable. A broken config file stops every command except `doctor` and `setup`, and `setup` replaces it.

## How pacca does its work

### Links and checkout variables

The stack runs the checkout that each repository's link leads to. pacca-control-plane's compose file reads each repository's directory from a variable, such as `${PACCA_CORTEX_API_DIR:-../pacca-cortex-api}`. A repository's variable is its name in upper case, with each `-` turned into `_` and `_DIR` added.

pacca removes every `PACCA_<X>_DIR` variable from the environment of each program it starts. Then, for every compose call and for the session key script, it sets one for each repository whose link leads to a checkout, to that checkout's real path. A value set in your shell never reaches compose, so the links alone decide what runs. pacca passes the variables in compose's environment, never with `--env-file`, so compose still reads the `.env` beside the compose file.

A service that mounts its checkout, such as `backend`, is recreated when its link changes. A service that only builds from its checkout, such as `frontend`, runs the new checkout after a build. `up` always builds.

### How sync picks a branch

`sync` works in two phases.

In phase 1, over the network, `sync` clones each repository that is missing and fetches the rest. It runs the first repository alone, so that a credential prompt appears once, then the rest `--jobs` at a time. Each repository's target branch is its `--use` pin, else `PACCA_BRANCH` when origin has it, else `PACCA_FALLBACK_BRANCH` when origin has it. A remote that cannot be asked is an error, never a reason to use another branch. Clone, fetch, and `ls-remote` get three tries, unless git's words show a failure that a retry cannot fix, such as `Authentication failed`. When any repository fails phase 1, `sync` names each failure and changes no checkout.

In phase 2, one repository at a time, `sync` finds the checkout. A plain clone is its own checkout. In a bare layout, it is the worktree on the target branch, which `sync` adds at `<repo>/<branch with / turned into _>` when there is none. `sync` points the link at the checkout, then switches the checkout to the branch and fast-forwards it to origin. A checkout with uncommitted changes, or a branch that has diverged from origin, is left as it is. `sync` lists it at the end and still exits 0.

A `--use` pin lasts one run. The next `sync` that includes that repository without a pin puts it back on `PACCA_BRANCH`.

### How install decides what to install

`install` reads the files in each linked checkout:

| The checkout has | It runs | It makes |
| --- | --- | --- |
| `pnpm-lock.yaml` | `pnpm install --frozen-lockfile` | `node_modules/` |
| `package-lock.json`, and no `pnpm-lock.yaml` | `npm ci` | `node_modules/` |
| `requirements.txt` | `uv venv --allow-existing .venv`, then `uv pip install -r requirements.txt`, with `-r requirements-dev.txt` when that file exists | `.venv/` |
| `pyproject.toml` with a `[project]` table, and no `requirements.txt` | `uv venv --allow-existing .venv`, then `uv pip install -e . -r pyproject.toml --all-extras` | `.venv/` |

`uv venv` gets `--python <major.minor>` from the first `FROM python:<tag>` line of the checkout's `Dockerfile`, when there is one. `uv pip install` names the `.venv` python, so an active environment in your shell does not change where the packages go.

Before it installs anything, `install` looks at every checkout and reports every reason it cannot go ahead. Each output directory must be git-ignored in its checkout.

Each output directory gets a stamp, `.pacca-install`, with a fingerprint of the recipe's commands and its input files. A directory whose stamp matches is up to date and is skipped. A stamp from other inputs, or from an install that was cut short, means `install` runs again. A `node_modules/` with no stamp is replaced, because it holds only what the lockfile names. A `.venv/` with no stamp is left alone with a note, because you may have put more in it. `install --remove` removes only directories that a stamp shows pacca made.

A tool that is missing fails only the repositories that need it, and the others still install. When a Node install is due, `install` notes each repository whose image runs another Node major than the one on PATH.

### How migrate finds the migrations

A service migrates with `python migrate.py` when its build context holds `migrate.py`, and otherwise with `alembic upgrade head` when it holds `alembic.ini`. Its database is the compose service that its `DATABASE_URL` names, and its schema comes from `options=-csearch_path=<schema>` in that URL.

`migrate` builds the images, starts only the databases with `docker compose up -d --wait`, and creates each schema with `psql` inside the database container, as the container's own user. Then it runs each migration in compose order, each in a container of its own with `docker compose run --rm --no-deps`. The first failure stops the run, so no service starts on a schema that is behind.

When alembic says `Can't locate revision identified by '<rev>'`, the database holds a migration from another branch. `migrate` names the service, the revision, and the worktree that defines it, and gives the two ways out. It does neither itself.

### The steps of up

`up` numbers eight steps on stderr:

1. Checking prerequisites: docker, its daemon, the compose plugin, and git with `--sync`.
2. Syncing the repositories with `--sync`. Without it, every link must have a checkout, and nothing is fetched or switched.
3. Checking the compose file, and that it reaches each repository through the repository's variable.
4. Env files: `up` makes the session key when it is missing, and names each env file that nothing makes.
5. Building the agent runner image, `synapse-runner:ci`, unless `PACCA_SKIP_RUNNER_IMAGE=1`.
6. Building the images with `docker compose build`.
7. Migrating the database, as `migrate` does.
8. Starting the stack with `docker compose up -d --wait`, then asking each page once a second, up to 20 times.

When a service does not come up, `up` names it with its state and prints the end of its log. A page that never answers fails the run in the same way. After the pages, `up` lists the repositories a sync left alone and the half-running hints.

### Half-running hints

A branch is half-running when two or more repositories have a worktree on it and the stack runs it in some of them but not all. `status` and `up` end with one hint per such branch, with the `pacca link` commands that run it everywhere. The default branch and the fallback never get a hint.

### Stopgaps

A stopgap covers a place where two repositories disagree. Today there is one. pacca-cortex-api's uvicorn refuses `--reload` (SYN-312), and the compose file still starts `backend` with it. `up` and `pacca compose` pass an override, `.pacca/override.json`, that starts the service without the flag, and say so. The override goes away once the compose file no longer asks for the flag.

### The session key

cortex-api does not start without its session key. When the compose config reads `.env.session-signing` or `.env.session-verify` and either is missing, `up` and `migrate` run pacca-control-plane's `scripts/local-session-key`. The script finds pacca-infrastructure through `PACCA_INFRASTRUCTURE_DIR`, and uses `openssl` and `python3`.

### The lock

`up`, `sync`, `link`, `install`, `migrate`, `down`, and most `pacca compose` subcommands take the workspace lock, `.pacca/lock/`. While another live run holds it, a second run exits 75. A lock whose pid is dead is cleared with a note. A lock with no pid yet is cleared once it is older than 10 seconds.

### Signals

On the first Ctrl-C or SIGTERM, pacca prints `Stopping git and docker. Press Ctrl-C again to exit at once.`, stops its child processes, releases the lock, and exits 130 for SIGINT or 143 for SIGTERM. A second signal kills the children and exits at once. During `pacca compose` and `logs --follow`, the child gets Ctrl-C itself, and pacca exits with the child's status.

## Output

stdout holds the result and nothing else. Everything else goes to stderr: step headers such as `==> [6/8] Building the images`, notes, errors, and the output of git, docker, npm, pnpm, uv, and the session key script. `--quiet` (`-q`) leaves out step headers, notes, and child output. When a child fails, its last lines still show above the error.

The layout is the same at a terminal and through a pipe. Only colour changes. `NO_COLOR` turns colour off and wins over `FORCE_COLOR`. `FORCE_COLOR` turns colour on, even for a pipe. pacca judges stdout and stderr on their own.

When stdout's reader goes away, as in `pacca status | head -1`, pacca stops quietly and exits 141.

## Errors

Each error that ends a run has a code, a reason, and a fix:

```text
[PACCA_TOOL_MISSING] git is not on PATH, and `pacca status` needs it
├▶ fix: install git, then run `pacca status` again
╰▶ see: file:///.../cli-next/docs/diagnostics.md#pacca_tool_missing
```

`docs/diagnostics.md` has a section for each code, with its reason, its fix, and an example. The `see:` line of an error printed as text links to that section. The JSON envelope gives each error's `code`, `message`, and `fix`, with no link.

## Exit statuses

| Status | Meaning                                                      |
| ------ | ------------------------------------------------------------ |
| 0      | The command did what was asked. An empty result is still 0.  |
| 1      | The command failed.                                          |
| 2      | The command line or a setting is wrong. Nothing was changed. |
| 75     | Another pacca run holds the workspace lock. Retry later.     |
| 130    | Interrupted by SIGINT.                                       |
| 141    | stdout was closed by its reader.                             |
| 143    | Stopped by SIGTERM.                                          |

## JSON output

With `--json`, before or after the command name, pacca prints exactly one JSON document on stdout. That holds on success, on failure, and on a usage error. `--json` does not work with `compose` or with `logs --follow`, which print another program's output. Help is always text.

Every document is an envelope:

```json
{ "schemaVersion": 1, "command": "status", "ok": true, "result": {} }
```

```json
{
  "schemaVersion": 1,
  "command": "install",
  "ok": false,
  "errors": [
    { "code": "PACCA_INSTALL_FAILED", "message": "...", "fix": "..." }
  ],
  "result": {}
}
```

- `command` is the command's name. It is null when no command was given, and the name as typed for an unknown command.
- On failure, `result` holds what the command finished before it stopped, for `doctor`, `sync`, `install`, and `up`. The other commands leave it out.
- Field names are camelCase. A documented field keeps its meaning, and new fields may be added. `schemaVersion` goes up only for a change that breaks a reader.
- Nothing pacca writes itself holds a secret.

### Result shapes

The shapes below are written as TypeScript types. A repository is its full name, such as `"pacca-cortex-api"`.

#### `--version`

```ts
type VersionResult = { version: string };
```

#### `status`

```ts
type StatusResult = {
  workspace: string;
  branch: string; // the default branch
  fallback: string;
  repos: {
    repo: string;
    layout: "bare" | "clone" | null; // null when the directory is not a git repository
    link: string | null; // the link's target as stored, null when there is no link
    running: Checkout | null; // null when there is no link, or it leads nowhere
    others: (
      | Checkout
      | { dir: string; branch: string | null; state: "gone" }
    )[];
  }[];
  hints: Hint[];
};

type Checkout = {
  dir: string; // relative to the repository directory, "" for a plain clone
  branch: string | null; // null on a detached HEAD
  sha: string | null; // the short commit
  state: "clean" | "dirty";
  ahead: number | null; // null when there is no upstream
  behind: number | null;
};

type Hint = {
  branch: string;
  checkedOut: string[]; // the repositories with a worktree on the branch
  running: string[]; // the repositories that run it
  commands: string[][]; // each command as an argument array
};
```

`ahead` and `behind` are as of the last fetch.

#### `ps`

```ts
type PsResult = {
  up: boolean; // true when every service is up
  services: {
    name: string;
    repo: string | null; // the repository it builds from
    state: string; // compose's state, or "absent" with no container
    health: "healthy" | "starting" | "unhealthy" | null;
    exitCode: number | null;
    up: boolean; // running, and neither unhealthy nor starting
  }[];
  pages: { label: string; service: string; url: string; answers: boolean }[];
};
```

`pages` lists only the pages whose service runs.

#### `logs`

```ts
type LogsResult = { services: { service: string; lines: string[] }[] };
```

#### `doctor`

```ts
type DoctorResult = {
  checks: {
    id:
      | "git"
      | "docker"
      | "session-key-tools"
      | "install-tools"
      | "settings"
      | "config"
      | "launcher"
      | "workspace"
      | "lock"
      | "stack";
    status: "ok" | "warn" | "fail" | "skip";
    summary: string;
    fix: string | null; // null exactly when status is "ok"
  }[];
};
```

The checks come in the order above. When a check fails, the envelope has `ok: false` and one error, `PACCA_DOCTOR_FAILED`, and still the full result. A `warn` or a `skip` does not fail.

#### `up`

```ts
type UpResult = {
  tookMs: number; // from when the process started
  pages: { label: string; service: string; url: string }[];
  left: Left[]; // the repositories a sync left alone, as in sync
  stopgaps: { repo: string; flag: string; because: string; service: string }[];
  missingEnvFiles: { file: string; services: string[] }[];
  hints: Hint[]; // as in status
};
```

#### `sync`

```ts
type SyncResult = {
  repos: {
    repo: string;
    branch: string | null;
    sha: string | null;
    how:
      | { kind: "planned" } // on PACCA_BRANCH from origin
      | { kind: "fallback" } // origin has no PACCA_BRANCH, so on the fallback
      | { kind: "pinned"; onOrigin: boolean } // on a --use branch
      | { kind: "left"; cause: "uncommitted" | "diverged" };
  }[];
  left: Left[];
};

type Left = {
  repo: string;
  cause: "uncommitted" | "diverged";
  branch: string | null; // the branch the checkout is on
  target: string; // the branch sync meant to run
  message: string;
};
```

#### `link`

```ts
type LinkResult = {
  repo: string;
  branch: string;
  checkout: string; // the checkout's real path
  link: string; // the link's new target
  previousLink: string | null;
};
```

#### `install`

```ts
type InstallResult = {
  repos: {
    repo: string;
    installs: {
      kind: "node" | "python";
      tool: "npm" | "pnpm" | "uv";
      outcome: "installed" | "current" | "kept" | "toolMissing" | "failed";
      ms: number | null; // only for "installed"
      reason: string | null; // only for "kept", "toolMissing", and "failed"
    }[];
  }[];
};
```

A repository that declares nothing has no installs. `kept` is a `.venv` pacca did not make.

#### `install --remove`

```ts
type RemoveResult = {
  repos: {
    repo: string;
    removed: ("node_modules" | ".venv")[];
    kept: ("node_modules" | ".venv")[];
  }[];
};
```

#### `migrate`

```ts
type MigrateResult = {
  databases: { service: string; schemas: string[] }[];
  migrations: { service: string; command: string[]; ms: number }[];
};
```

#### `down`

```ts
type DownResult = { project: string };
```

#### `setup`

```ts
type SetupResult = {
  configFile: string;
  workspace: string;
  branch: string | null;
  fallback: string | null;
  launcher: string;
  binOnPath: boolean; // whether ~/.local/bin is on PATH
};
```

#### `setup --remove`

```ts
type SetupRemoveResult = {
  removed: string[]; // paths
  kept: string[]; // a launcher pacca did not make
};
```

## Development

```sh
vp install            # dependencies; also installs the pre-commit hook
vp check              # format, lint, and type check
vp test               # unit, e2e, and invariants tests
vp test run --coverage
vp run mutation       # Stryker over src/domain, src/utils, and src/adapters/terminal.ts
vp pack               # build dist/main.mjs, the `pacca` command
```

- Each folder under `src/` is a layer: `domain/` holds pure functions of data, `adapters/` talks to the system, `actions/` runs one command's steps, `cli/` parses the command line and prints, and `diagnostics/` holds the error catalog. Only `src/main.ts` touches `process`. `tools/layers.ts` turns these rules into lint errors.
- The e2e tests run pacca in a sandbox with its own `HOME`, `XDG_CONFIG_HOME`, working directory, and `PATH`. git and docker on that `PATH` are stubs in `test/fixture/bin/`, so no test contacts GitHub or Docker.
- `docs/diagnostics.md` is generated from the catalog. When it differs, `vp test` fails once and rewrites it.

pacca leaves these libraries out on purpose:

| Library | What pacca uses instead |
| --- | --- |
| picocolors, chalk | `styleText` from `node:util`, with pacca's own rules for `NO_COLOR` and `FORCE_COLOR` |
| cosmiconfig | one JSON file at a fixed path, parsed with zod |
| env-paths | a small helper for `XDG_CONFIG_HOME` and `~/.local/bin` |
| tinyglobby | no command needs a glob |
| execa | `node:child_process`, in `src/adapters/run.ts` |
| msw | real pages served on local ports in the tests |
| memfs | real files in temporary directories in the tests |
