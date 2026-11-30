const DOCKER_COMMANDS = "`ps`, `logs`, `compose`, `up`, `migrate`, and `down`";

const SESSION_KEY =
  "the session key script, when `up` or `migrate` will run it";

const INSTALLS = "`install`, for each checkout whose files use it";

export const TOOLS = {
  git: {
    install: "https://git-scm.com/install/",
    neededBy:
      "`status`, `sync`, `link`, `install`, `up --sync`, and the half-running hints of `up`",
  },
  docker: {
    install: "https://docs.docker.com/get-docker/",
    neededBy: DOCKER_COMMANDS,
  },
  "docker compose": {
    install: "https://docs.docker.com/compose/install/",
    neededBy: DOCKER_COMMANDS,
  },
  openssl: {
    install: "https://openssl-library.org/source/",
    neededBy: SESSION_KEY,
  },
  python3: {
    install: "https://www.python.org/downloads/",
    neededBy: SESSION_KEY,
  },
  npm: {
    install:
      "https://docs.npmjs.com/downloading-and-installing-node-js-and-npm/",
    neededBy: INSTALLS,
  },
  pnpm: {
    install: "https://pnpm.io/installation",
    neededBy: INSTALLS,
  },
  uv: {
    install: "https://docs.astral.sh/uv/getting-started/installation/",
    neededBy: INSTALLS,
  },
  node: {
    install: "https://nodejs.org/en/download",
    neededBy: "the Node version note of `install`, and the launcher",
  },
} as const satisfies Record<
  string,
  { readonly install: string; readonly neededBy: string }
>;

export type Tool = keyof typeof TOOLS;

export type Program = Exclude<Tool, "docker compose">;
