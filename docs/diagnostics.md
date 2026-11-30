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

## PACCA_USAGE

- Why: unknown option '--colour'
- Fix: run `pacca status --help` to see how to use it

Example:

```text
[PACCA_USAGE] unknown option '--colour'
╰▶ fix: run `pacca status --help` to see how to use it
```
