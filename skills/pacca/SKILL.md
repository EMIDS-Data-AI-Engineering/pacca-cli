---
name: pacca
description: Run and inspect the Pacca local stack with the pacca CLI. Use when you need to know whether the stack is up and where its pages are, run a branch of one Pacca repository in the stack, update one repository from origin, find why a service fails, seed the database, or pick up a code change. Covers `pacca --json doctor`, `status`, and `ps`, `link` then `up`, `sync <repo>`, `logs`, `pacca compose exec`, the lock's exit 75, and which commands to leave to the developer.
---

# pacca

pacca runs the Pacca local stack from a workspace of 13 repositories. The stack runs the checkout that each repository's link, `.pacca/checkouts/<repo>`, leads to. The stack is shared with the developer and with other agent sessions, so change it only as far as your task needs.

## Start here

Run these three reads first. None of them changes anything or takes the lock.

```sh
pacca --json doctor   # what pacca needs, all at once
pacca --json status   # which checkout each repository runs, and its state
pacca --json ps       # whether the stack runs, and where its pages answer
```

Every `--json` run prints one envelope on stdout. Read `ok` first. When it is `false`, each entry of `errors` has a `code`, a `message`, and a `fix`, and the `fix` names the command to run.

- `doctor`: `result.checks[]` has `id`, `status` (`ok`, `warn`, `fail`, or `skip`), `summary`, and `fix`. Act on each `fail`. A `warn` does not stop the stack.
- `status`: in `result.repos[]`, `running` is null when the repository has no checkout, and `running.branch` is the branch the stack runs. Each of `result.hints[]` gives `commands` that run a half-running branch everywhere.
- `ps`: `result.up` is true when every service is up. `result.services[]` has `name`, `state`, `health`, `exitCode`, and `up`. `result.pages[]` has `label`, `url`, and `answers`.

## Jobs

### See whether the stack is up, and where its pages are

```sh
pacca --json ps
```

Use `result.up`, then the `url` of each page whose `answers` is true.

### Run my branch of one repository

```sh
pacca link pacca-cortex-ui feature/x
pacca --quiet --json up
```

`link` points that repository's link at the checkout of the branch, adding a worktree when there is none. It never fetches or switches. `up` then builds and starts the stack on it. A later `sync` that includes that repository puts it back on the default branch.

### Update one repository from origin

```sh
pacca sync pacca-cortex-api
```

`sync` fetches, switches, and fast-forwards only the repositories you name. It leaves a checkout with uncommitted changes, or one that has diverged, as it is, and lists it in `result.left`.

### Find why a service fails

```sh
pacca --json ps
pacca logs backend --tail 200
```

In `ps`, find each service whose `up` is false, with its `state`, `health`, and `exitCode`. Then read that service's log. `logs` also takes a repository's name, such as `cortex-api` for `backend`.

### Seed the database

```sh
pacca compose exec backend python seed.py
```

### Pick up a code change

```sh
pacca --quiet --json up
```

`up` rebuilds the images, migrates the databases, and recreates what changed. It changes nothing when nothing changed.

## Rules

- Use `--json` whenever you parse the output, and add `--quiet` for `up`. stdout then holds the envelope alone.
- Exit 75 means another pacca run holds the workspace lock. Wait, then retry the same command.
- Exit 2 means the command line or a setting is wrong, and nothing changed. Read the error's `fix`.
- Do not run `down`, a `sync` with no repository names, `up --sync`, `install --remove`, or `setup` unless the user asked.
- Run `pacca --json ps` before `up`. Run `down` afterwards only if that `ps` said the stack was not up.
- Use `pacca compose` only when no pacca command covers the job. Its output passes through unchanged, so it can show secrets.
- `pacca <command> --help` shows what a command changes, with an example.
