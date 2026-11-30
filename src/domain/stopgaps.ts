import type { RepoName } from "./repos.ts";
import { builtFrom } from "./stack.ts";
import type { Checkouts, StackService } from "./stack.ts";

/** A place where two repositories disagree and pacca may change neither. */
export interface Stopgap {
  readonly because: string;
  readonly flag: string;
  readonly repo: RepoName;
}

export const STOPGAPS = [
  {
    because: "pacca-cortex-api's uvicorn refuses it (SYN-312)",
    flag: "--reload",
    repo: "pacca-cortex-api",
  },
] as const satisfies readonly Stopgap[];

export interface AppliedStopgap extends Stopgap {
  readonly service: string;
}

const COMPOSE_FILE = "pacca-control-plane's docker-compose.yml";

/**
 * The stopgaps that apply to a compose config, and the override that applies
 * them. A stopgap applies to each service built from its repository whose
 * command holds its flag as a word. The override is a compose file, in JSON,
 * that gives each such service its command without those flags, or null when
 * no stopgap applies.
 */
export const planStopgaps = (
  services: readonly StackService[],
  checkouts: Checkouts,
  stopgaps: readonly Stopgap[] = STOPGAPS
) => {
  const applied = services.flatMap((service) => {
    const repo = builtFrom(service, checkouts);

    return stopgaps.flatMap((stopgap) =>
      stopgap.repo === repo && service.command?.includes(stopgap.flag) === true
        ? [{ ...stopgap, service: service.name } satisfies AppliedStopgap]
        : []
    );
  });

  const commands = services.flatMap(({ command, name }) => {
    const flags = new Set(
      applied.flatMap((each) => (each.service === name ? [each.flag] : []))
    );

    return command === null || flags.size === 0
      ? []
      : [
          [
            name,
            { command: command.filter((word) => !flags.has(word)) },
          ] as const,
        ];
  });

  return {
    applied,
    override:
      commands.length === 0
        ? null
        : `${JSON.stringify({ services: Object.fromEntries(commands) })}\n`,
  };
};

/** The two notes an applied stopgap prints: what changed, and the real fix. */
export const stopgapNotes = ({ because, flag, service }: AppliedStopgap) => [
  `${service} runs without ${flag}, because ${because}`,
  `the real fix is to drop ${flag} from ${service}'s command in ${COMPOSE_FILE}`,
];
