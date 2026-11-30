const DOCKER_COMMANDS = "`ps`, `logs`, `compose`, `up`, `migrate`, and `down`";

const SESSION_KEY =
  "the session key script, when `up` or `migrate` will run it";

const INSTALLS = "`install`, for each checkout whose files use it";

export const DAEMON_DOWN = "docker's daemon does not answer `docker info`";

export const START_DAEMON =
  "start Docker Desktop or the docker daemon (`sudo service docker start`), or join the docker group";

export const TOOLS = {
  git: {
    missing: "git is not on PATH",
    product: "git",
    install: "https://git-scm.com/install/",
    neededBy:
      "`status`, `sync`, `link`, `install`, `up --sync`, and the half-running hints of `up`",
  },
  docker: {
    missing: "docker is not on PATH",
    product: "Docker Desktop or Docker Engine",
    install: "https://docs.docker.com/get-docker/",
    neededBy: DOCKER_COMMANDS,
  },
  "docker compose": {
    missing: "docker has no compose plugin of version 2 or later",
    product: "the Docker Compose plugin",
    install: "https://docs.docker.com/compose/install/",
    neededBy: DOCKER_COMMANDS,
  },
  openssl: {
    missing: "openssl is not on PATH",
    purpose: "to make the session key",
    product: "openssl",
    install: "https://openssl-library.org/source/",
    neededBy: SESSION_KEY,
  },
  python3: {
    missing: "python3 is not on PATH",
    purpose: "to make the session key",
    product: "python3",
    install: "https://www.python.org/downloads/",
    neededBy: SESSION_KEY,
  },
  npm: {
    missing: "npm is not on PATH",
    product: "npm",
    install:
      "https://docs.npmjs.com/downloading-and-installing-node-js-and-npm/",
    neededBy: INSTALLS,
  },
  pnpm: {
    missing: "pnpm is not on PATH",
    product: "pnpm",
    install: "https://pnpm.io/installation",
    neededBy: INSTALLS,
  },
  uv: {
    missing: "uv is not on PATH",
    product: "uv",
    install: "https://docs.astral.sh/uv/getting-started/installation/",
    neededBy: INSTALLS,
  },
  node: {
    missing: "node is not on PATH",
    product: "Node",
    install: "https://nodejs.org/en/download",
    neededBy: "the Node version note of `install`, and the launcher",
  },
} as const satisfies Record<
  string,
  {
    readonly install: string;
    readonly missing: string;
    readonly neededBy: string;
    readonly product: string;
    readonly purpose?: string;
  }
>;

export type Tool = keyof typeof TOOLS;

export type Program = Exclude<Tool, "docker compose">;
