<!-- Generated from src/diagnostics/catalog.ts. `vp test` rewrites it when it is out of date. Do not edit it by hand. -->

# pacca error codes

Each section is one code that pacca prints when a run ends with an error. pacca links each error to its section.

## PACCA_BRANCH_MISSING

- Why: pacca-cortex-api: origin has neither 'dev' nor the fallback 'main'
- Fix: set PACCA_BRANCH to a branch origin has, or pass `--use pacca-cortex-api=<branch>`

Example:

```text
[PACCA_BRANCH_MISSING] pacca-cortex-api: origin has neither 'dev' nor the fallback 'main'
╰▶ fix: set PACCA_BRANCH to a branch origin has, or pass `--use pacca-cortex-api=<branch>`
```

## PACCA_CANNOT_MAKE_WORKSPACE

- Why: '/home/you/notes', from -C, is not a workspace, and pacca makes one only in a directory that is missing, empty, or left by a sync that failed, but it holds 'todo.txt'
- Fix: give -C a directory that is missing, empty, or a workspace, or move those entries aside

Example:

```text
[PACCA_CANNOT_MAKE_WORKSPACE] '/home/you/notes', from -C, is not a workspace, and pacca makes one only in a directory that is missing, empty, or left by a sync that failed, but it holds 'todo.txt'
╰▶ fix: give -C a directory that is missing, empty, or a workspace, or move those entries aside
```

## PACCA_CANNOT_WRITE

- Why: pacca cannot write '/home/you/.local/bin/pacca'
- Fix: make sure you can write files in '/home/you/.local/bin', then run `pacca setup` again

Example:

```text
[PACCA_CANNOT_WRITE] pacca cannot write '/home/you/.local/bin/pacca'
╰▶ fix: make sure you can write files in '/home/you/.local/bin', then run `pacca setup` again
```

## PACCA_CLONE_UNUSABLE

- Why: pacca-cortex-api: '/home/you/pacca/pacca-cortex-api' exists but is not a git repository
- Fix: move '/home/you/pacca/pacca-cortex-api' aside, then run `pacca sync` again

Example:

```text
[PACCA_CLONE_UNUSABLE] pacca-cortex-api: '/home/you/pacca/pacca-cortex-api' exists but is not a git repository
╰▶ fix: move '/home/you/pacca/pacca-cortex-api' aside, then run `pacca sync` again
```

## PACCA_COMPOSE_FAILED

- Why: `docker compose ps --all --format json` exited with status 1: no such service: backend
- Fix: fix what compose reports above, then run `pacca ps` again

Example:

```text
[PACCA_COMPOSE_FAILED] `docker compose ps --all --format json` exited with status 1: no such service: backend
╰▶ fix: fix what compose reports above, then run `pacca ps` again
```

## PACCA_COMPOSE_UNREADABLE

- Why: compose cannot read '/home/you/pacca/pacca-control-plane/dev/docker-compose.yml': `docker compose config` exited with status 1
- Fix: fix the compose file as compose's message above says, then run `pacca ps` again

Example:

```text
[PACCA_COMPOSE_UNREADABLE] compose cannot read '/home/you/pacca/pacca-control-plane/dev/docker-compose.yml': `docker compose config` exited with status 1
╰▶ fix: fix the compose file as compose's message above says, then run `pacca ps` again
```

## PACCA_COMPOSE_PATH_WRONG

- Why: backend's build context '/home/you/pacca/pacca-cortex-api' is in pacca-cortex-api's directory, but not in the checkout its link leads to, '/home/you/pacca/pacca-cortex-api/dev'
- Fix: write that path in pacca-control-plane's compose file as `${PACCA_CORTEX_API_DIR:-../pacca-cortex-api}`, then run `pacca up` again

Example:

```text
[PACCA_COMPOSE_PATH_WRONG] backend's build context '/home/you/pacca/pacca-cortex-api' is in pacca-cortex-api's directory, but not in the checkout its link leads to, '/home/you/pacca/pacca-cortex-api/dev'
╰▶ fix: write that path in pacca-control-plane's compose file as `${PACCA_CORTEX_API_DIR:-../pacca-cortex-api}`, then run `pacca up` again
```

## PACCA_DATABASE_AHEAD

- Why: backend: the database holds the migration '112f27be4656', which this checkout of pacca-cortex-api does not have, so it came from another branch. The worktree '/home/you/pacca/pacca-cortex-api/feature_login', on 'feature/login', defines it
- Fix: do one of two things. Either link pacca-cortex-api to that worktree with `pacca link pacca-cortex-api feature/login`, run `pacca compose run --rm --no-deps backend alembic downgrade f6c3d9a2b8e4` there, then run `pacca link pacca-cortex-api dev` and `pacca migrate` again. Or reset the database with `pacca down` and `docker volume rm pacca-control-plane_postgres_data`, which deletes every service's data in it, then run `pacca migrate` and seed it again

Example:

```text
[PACCA_DATABASE_AHEAD] backend: the database holds the migration '112f27be4656', which this checkout of pacca-cortex-api does not have, so it came from another branch. The worktree '/home/you/pacca/pacca-cortex-api/feature_login', on 'feature/login', defines it
╰▶ fix: do one of two things. Either link pacca-cortex-api to that worktree with `pacca link pacca-cortex-api feature/login`, run `pacca compose run --rm --no-deps backend alembic downgrade f6c3d9a2b8e4` there, then run `pacca link pacca-cortex-api dev` and `pacca migrate` again. Or reset the database with `pacca down` and `docker volume rm pacca-control-plane_postgres_data`, which deletes every service's data in it, then run `pacca migrate` and seed it again
```

## PACCA_DATABASE_DID_NOT_START

- Why: the database service postgres did not start: `docker compose up -d --wait postgres` exited with status 1: container pacca-control-plane-postgres-1 is unhealthy
- Fix: see why with `pacca logs postgres`, then run `pacca migrate` again

Example:

```text
[PACCA_DATABASE_DID_NOT_START] the database service postgres did not start: `docker compose up -d --wait postgres` exited with status 1: container pacca-control-plane-postgres-1 is unhealthy
╰▶ fix: see why with `pacca logs postgres`, then run `pacca migrate` again
```

## PACCA_DOCKER_DAEMON_DOWN

- Why: docker's daemon does not answer `docker info`, and `pacca ps` needs it
- Fix: start Docker Desktop or the docker daemon (`sudo service docker start`), or join the docker group, then run `pacca ps` again

Example:

```text
[PACCA_DOCKER_DAEMON_DOWN] docker's daemon does not answer `docker info`, and `pacca ps` needs it
╰▶ fix: start Docker Desktop or the docker daemon (`sudo service docker start`), or join the docker group, then run `pacca ps` again
```

## PACCA_DOCTOR_FAILED

- Why: the doctor checks 'settings' and 'workspace' failed
- Fix: follow each failed check's fix, then run `pacca doctor` again

Example:

```text
[PACCA_DOCTOR_FAILED] the doctor checks 'settings' and 'workspace' failed
╰▶ fix: follow each failed check's fix, then run `pacca doctor` again
```

## PACCA_GIT_FAILED

- Why: pacca-cortex-api: `git status --porcelain=v2 --branch -z` in '/home/you/pacca/pacca-cortex-api/dev' exited with status 128: fatal: not a git repository (or any of the parent directories): .git
- Fix: fix what git reported for pacca-cortex-api, then run `pacca status` again

Example:

```text
[PACCA_GIT_FAILED] pacca-cortex-api: `git status --porcelain=v2 --branch -z` in '/home/you/pacca/pacca-cortex-api/dev' exited with status 128: fatal: not a git repository (or any of the parent directories): .git
╰▶ fix: fix what git reported for pacca-cortex-api, then run `pacca status` again
```

## PACCA_GIT_NETWORK_FAILED

- Why: pacca-cortex-api: `git fetch -q --prune origin` in '/home/you/pacca/pacca-cortex-api' exited with status 128 on each of 3 tries: fatal: unable to access 'https://github.com/EMIDS-Data-AI-Engineering/pacca-cortex-api.git/': Could not resolve host: github.com
- Fix: check the network, and that git can reach origin with your credentials, then run `pacca sync` again

Example:

```text
[PACCA_GIT_NETWORK_FAILED] pacca-cortex-api: `git fetch -q --prune origin` in '/home/you/pacca/pacca-cortex-api' exited with status 128 on each of 3 tries: fatal: unable to access 'https://github.com/EMIDS-Data-AI-Engineering/pacca-cortex-api.git/': Could not resolve host: github.com
╰▶ fix: check the network, and that git can reach origin with your credentials, then run `pacca sync` again
```

## PACCA_IMAGE_BUILD_FAILED

- Why: `docker compose build backend synapse_backend` exited with status 17: failed to solve: process "/bin/sh -c pip install -r requirements.txt" did not complete successfully: exit code: 1
- Fix: fix what the build printed above, then run `pacca migrate` again

Example:

```text
[PACCA_IMAGE_BUILD_FAILED] `docker compose build backend synapse_backend` exited with status 17: failed to solve: process "/bin/sh -c pip install -r requirements.txt" did not complete successfully: exit code: 1
╰▶ fix: fix what the build printed above, then run `pacca migrate` again
```

## PACCA_INSTALL_FAILED

- Why: pacca-cortex-ui: `npm ci` exited with status 1: npm error `npm ci` can only install packages when your package.json and package-lock.json are in sync
- Fix: fix what npm reported above for pacca-cortex-ui, then run `pacca install pacca-cortex-ui`

Example:

```text
[PACCA_INSTALL_FAILED] pacca-cortex-ui: `npm ci` exited with status 1: npm error `npm ci` can only install packages when your package.json and package-lock.json are in sync
╰▶ fix: fix what npm reported above for pacca-cortex-ui, then run `pacca install pacca-cortex-ui`
```

## PACCA_INVALID_CONFIG

- Why: config file '/home/you/.config/pacca/config.json' has branch "feature/", which is not a valid branch name
- Fix: fix it, or delete it and run `pacca setup` again

Example:

```text
[PACCA_INVALID_CONFIG] config file '/home/you/.config/pacca/config.json' has branch "feature/", which is not a valid branch name
╰▶ fix: fix it, or delete it and run `pacca setup` again
```

## PACCA_INVALID_PYPROJECT

- Why: pacca-requirements: '/home/you/pacca/pacca-requirements/dev/pyproject.toml' is not valid TOML: illegal character in key, at line 1, column 9
- Fix: fix '/home/you/pacca/pacca-requirements/dev/pyproject.toml', then run `pacca install pacca-requirements`

Example:

```text
[PACCA_INVALID_PYPROJECT] pacca-requirements: '/home/you/pacca/pacca-requirements/dev/pyproject.toml' is not valid TOML: illegal character in key, at line 1, column 9
╰▶ fix: fix '/home/you/pacca/pacca-requirements/dev/pyproject.toml', then run `pacca install pacca-requirements`
```

## PACCA_INVALID_SETTING

- Why: variable PACCA_JOBS '0' is not a whole number from 1 to 32
- Fix: set PACCA_JOBS to a whole number from 1 to 32, or unset it

Example:

```text
[PACCA_INVALID_SETTING] variable PACCA_JOBS '0' is not a whole number from 1 to 32
╰▶ fix: set PACCA_JOBS to a whole number from 1 to 32, or unset it
```

## PACCA_LAUNCHER_NOT_PACCAS

- Why: '/home/you/.local/bin/pacca' is not a launcher `pacca setup` made, so setup leaves it alone and saves nothing
- Fix: move '/home/you/.local/bin/pacca' aside, then run `pacca setup` again

Example:

```text
[PACCA_LAUNCHER_NOT_PACCAS] '/home/you/.local/bin/pacca' is not a launcher `pacca setup` made, so setup leaves it alone and saves nothing
╰▶ fix: move '/home/you/.local/bin/pacca' aside, then run `pacca setup` again
```

## PACCA_LINK_BLOCKED

- Why: '/home/you/pacca/.pacca/checkouts/pacca-cortex-api' is not a symlink, so pacca cannot point it at a checkout
- Fix: move '/home/you/pacca/.pacca/checkouts/pacca-cortex-api' aside, then run `pacca link` again

Example:

```text
[PACCA_LINK_BLOCKED] '/home/you/pacca/.pacca/checkouts/pacca-cortex-api' is not a symlink, so pacca cannot point it at a checkout
╰▶ fix: move '/home/you/pacca/.pacca/checkouts/pacca-cortex-api' aside, then run `pacca link` again
```

## PACCA_LOCK_HELD

- Why: another pacca run, pid 48213, holds the workspace lock '/home/you/pacca/.pacca/lock'
- Fix: wait for that run to finish, then run `pacca up` again

Example:

```text
[PACCA_LOCK_HELD] another pacca run, pid 48213, holds the workspace lock '/home/you/pacca/.pacca/lock'
╰▶ fix: wait for that run to finish, then run `pacca up` again
```

## PACCA_LOCK_UNUSABLE

- Why: '/home/you/pacca/.pacca/lock' is not a directory, so it cannot be the workspace lock
- Fix: move '/home/you/pacca/.pacca/lock' aside, then run `pacca up` again

Example:

```text
[PACCA_LOCK_UNUSABLE] '/home/you/pacca/.pacca/lock' is not a directory, so it cannot be the workspace lock
╰▶ fix: move '/home/you/pacca/.pacca/lock' aside, then run `pacca up` again
```

## PACCA_MIGRATION_FAILED

- Why: code: its migration `alembic upgrade head` exited with status 1: sqlalchemy.exc.ProgrammingError: relation "widgets" does not exist
- Fix: fix what code's migration printed above, then run `pacca migrate` again

Example:

```text
[PACCA_MIGRATION_FAILED] code: its migration `alembic upgrade head` exited with status 1: sqlalchemy.exc.ProgrammingError: relation "widgets" does not exist
╰▶ fix: fix what code's migration printed above, then run `pacca migrate` again
```

## PACCA_NODE_UNUSABLE

- Why: the node on PATH is version 'v22.12.0', and pacca needs Node 26 or later
- Fix: install Node 26 or later (https://nodejs.org/en/download) and put it first on PATH, then run the pacca command again

Example:

```text
[PACCA_NODE_UNUSABLE] the node on PATH is version 'v22.12.0', and pacca needs Node 26 or later
╰▶ fix: install Node 26 or later (https://nodejs.org/en/download) and put it first on PATH, then run the pacca command again
```

## PACCA_NO_CHECKOUT

- Why: pacca-cortex-api has no branch 'feature/login': neither a local branch nor origin/feature/login as of the last fetch
- Fix: run `pacca sync pacca-cortex-api --use pacca-cortex-api=feature/login`, which fetches it and links it

Example:

```text
[PACCA_NO_CHECKOUT] pacca-cortex-api has no branch 'feature/login': neither a local branch nor origin/feature/login as of the last fetch
╰▶ fix: run `pacca sync pacca-cortex-api --use pacca-cortex-api=feature/login`, which fetches it and links it
```

## PACCA_NOT_IGNORED

- Why: pacca-cortex-ui: git does not ignore node_modules/ in '/home/you/pacca/pacca-cortex-ui/dev', so installing there would leave untracked files
- Fix: add `node_modules/` to the .gitignore in '/home/you/pacca/pacca-cortex-ui/dev', or to git's info/exclude file, then run `pacca install pacca-cortex-ui`

Example:

```text
[PACCA_NOT_IGNORED] pacca-cortex-ui: git does not ignore node_modules/ in '/home/you/pacca/pacca-cortex-ui/dev', so installing there would leave untracked files
╰▶ fix: add `node_modules/` to the .gitignore in '/home/you/pacca/pacca-cortex-ui/dev', or to git's info/exclude file, then run `pacca install pacca-cortex-ui`
```

## PACCA_NOTHING_TO_STOP

- Why: there is nothing to stop in the workspace '/home/you/pacca': pacca-control-plane has no checkout, so there is no compose file to read
- Fix: if the stack runs from another workspace, stop it with `pacca -C <workspace> down`

Example:

```text
[PACCA_NOTHING_TO_STOP] there is nothing to stop in the workspace '/home/you/pacca': pacca-control-plane has no checkout, so there is no compose file to read
╰▶ fix: if the stack runs from another workspace, stop it with `pacca -C <workspace> down`
```

## PACCA_NOT_SYNCED

- Why: pacca-cortex-api has no checkout in the workspace '/home/you/pacca'
- Fix: run `pacca sync pacca-cortex-api`, then run `pacca install` again

Example:

```text
[PACCA_NOT_SYNCED] pacca-cortex-api has no checkout in the workspace '/home/you/pacca'
╰▶ fix: run `pacca sync pacca-cortex-api`, then run `pacca install` again
```

## PACCA_NO_WORKSPACE

- Why: '/home/you/pacca', from -C, is not a workspace: a workspace holds .pacca/checkouts/ or a clone of a repository in the table
- Fix: name a workspace with -C <dir>, or run `pacca setup` inside one to save it

Example:

```text
[PACCA_NO_WORKSPACE] '/home/you/pacca', from -C, is not a workspace: a workspace holds .pacca/checkouts/ or a clone of a repository in the table
╰▶ fix: name a workspace with -C <dir>, or run `pacca setup` inside one to save it
```

## PACCA_PAGE_SILENT

- Why: the page Cortex UI at http://localhost:3015 (service frontend) did not answer in 20 tries a second apart
- Fix: see why in the log above, or with `pacca logs frontend`, then run `pacca up` again

Example:

```text
[PACCA_PAGE_SILENT] the page Cortex UI at http://localhost:3015 (service frontend) did not answer in 20 tries a second apart
╰▶ fix: see why in the log above, or with `pacca logs frontend`, then run `pacca up` again
```

## PACCA_SCHEMAS_FAILED

- Why: postgres: creating the schemas code_connector and work_items failed: psql exited with status 1: psql: error: connection to server on socket "/var/run/postgresql/.s.PGSQL.5432" failed: No such file or directory
- Fix: fix what psql printed above, then run `pacca migrate` again

Example:

```text
[PACCA_SCHEMAS_FAILED] postgres: creating the schemas code_connector and work_items failed: psql exited with status 1: psql: error: connection to server on socket "/var/run/postgresql/.s.PGSQL.5432" failed: No such file or directory
╰▶ fix: fix what psql printed above, then run `pacca migrate` again
```

## PACCA_SERVICE_NOT_UP

- Why: the stack did not come up: backend keeps restarting (exit status 1)
- Fix: see why in the log above, or with `pacca logs backend`, then run `pacca up` again

Example:

```text
[PACCA_SERVICE_NOT_UP] the stack did not come up: backend keeps restarting (exit status 1)
╰▶ fix: see why in the log above, or with `pacca logs backend`, then run `pacca up` again
```

## PACCA_SESSION_KEY_FAILED

- Why: a session key file the compose config reads is missing, and there is no executable '/home/you/pacca/pacca-control-plane/dev/scripts/local-session-key' to make it
- Fix: is pacca-control-plane on its default branch? `pacca status pacca-control-plane` shows its branch, and `pacca sync pacca-control-plane` puts it there, then run `pacca up` again

Example:

```text
[PACCA_SESSION_KEY_FAILED] a session key file the compose config reads is missing, and there is no executable '/home/you/pacca/pacca-control-plane/dev/scripts/local-session-key' to make it
╰▶ fix: is pacca-control-plane on its default branch? `pacca status pacca-control-plane` shows its branch, and `pacca sync pacca-control-plane` puts it there, then run `pacca up` again
```

## PACCA_TOOL_MISSING

- Why: git is not on PATH, and `pacca status` needs it
- Fix: install git, then run `pacca status` again

Example:

```text
[PACCA_TOOL_MISSING] git is not on PATH, and `pacca status` needs it
╰▶ fix: install git, then run `pacca status` again
```

| Tool | What in pacca needs it | Install page |
| --- | --- | --- |
| `git` | `status`, `sync`, `link`, `install`, `up --sync`, and the half-running hints of `up` | <https://git-scm.com/install/> |
| `docker` | `ps`, `logs`, `compose`, `up`, `migrate`, and `down` | <https://docs.docker.com/get-docker/> |
| `docker compose` | `ps`, `logs`, `compose`, `up`, `migrate`, and `down` | <https://docs.docker.com/compose/install/> |
| `openssl` | the session key script, when `up` or `migrate` will run it | <https://openssl-library.org/source/> |
| `python3` | the session key script, when `up` or `migrate` will run it | <https://www.python.org/downloads/> |
| `npm` | `install`, for each checkout whose files use it | <https://docs.npmjs.com/downloading-and-installing-node-js-and-npm/> |
| `pnpm` | `install`, for each checkout whose files use it | <https://pnpm.io/installation> |
| `uv` | `install`, for each checkout whose files use it | <https://docs.astral.sh/uv/getting-started/installation/> |
| `node` | the Node version note of `install`, and the launcher | <https://nodejs.org/en/download> |

## PACCA_UNEXPECTED

- Why: pacca stopped on an error it did not expect
- Fix: report it as a bug in pacca, with all of this output

Example:

```text
[PACCA_UNEXPECTED] pacca stopped on an error it did not expect
╰▶ fix: report it as a bug in pacca, with all of this output
```

## PACCA_UNKNOWN_CHECKOUT_VARIABLE

- Why: the compose file '/home/you/pacca/pacca-control-plane/dev/docker-compose.yml' reads PACCA_NOBODY_DIR, which names pacca-nobody, a repository that is not in pacca's table
- Fix: add pacca-nobody to pacca's repository table, or take PACCA_NOBODY_DIR out of pacca-control-plane's compose file, then run `pacca up` again

Example:

```text
[PACCA_UNKNOWN_CHECKOUT_VARIABLE] the compose file '/home/you/pacca/pacca-control-plane/dev/docker-compose.yml' reads PACCA_NOBODY_DIR, which names pacca-nobody, a repository that is not in pacca's table
╰▶ fix: add pacca-nobody to pacca's repository table, or take PACCA_NOBODY_DIR out of pacca-control-plane's compose file, then run `pacca up` again
```

## PACCA_UNKNOWN_COMMAND

- Why: unknown command 'statsu'
- Fix: did you mean 'status'? `pacca --help` lists every command

Example:

```text
[PACCA_UNKNOWN_COMMAND] unknown command 'statsu'
╰▶ fix: did you mean 'status'? `pacca --help` lists every command
```

## PACCA_UNKNOWN_REPO

- Why: unknown repository 'cortx-api'
- Fix: did you mean 'cortex-api'? The repositories are control-plane, infrastructure, cortex-api, cortex-ui, synapse-api, synapse-ui, connector-work-items, connector-code, connector-notifications, connector-inference, requirements, container-orchestrator, and agent-runner, each with or without 'pacca-'

Example:

```text
[PACCA_UNKNOWN_REPO] unknown repository 'cortx-api'
╰▶ fix: did you mean 'cortex-api'? The repositories are control-plane, infrastructure, cortex-api, cortex-ui, synapse-api, synapse-ui, connector-work-items, connector-code, connector-notifications, connector-inference, requirements, container-orchestrator, and agent-runner, each with or without 'pacca-'
```

## PACCA_UNKNOWN_SERVICE

- Why: unknown service 'backnd'
- Fix: name one of the compose file's services: backend, frontend, mail, and postgres

Example:

```text
[PACCA_UNKNOWN_SERVICE] unknown service 'backnd'
╰▶ fix: name one of the compose file's services: backend, frontend, mail, and postgres
```

## PACCA_UNSUPPORTED_PLATFORM

- Why: pacca runs on macOS and Linux, not on Windows itself
- Fix: run pacca inside WSL 2

Example:

```text
[PACCA_UNSUPPORTED_PLATFORM] pacca runs on macOS and Linux, not on Windows itself
╰▶ fix: run pacca inside WSL 2
```

## PACCA_USAGE

- Why: unknown option '--colour'
- Fix: run `pacca status --help` to see how to use it

Example:

```text
[PACCA_USAGE] unknown option '--colour'
╰▶ fix: run `pacca status --help` to see how to use it
```
