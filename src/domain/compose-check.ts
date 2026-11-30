import { isCheckoutVariable, REPOS, repoOfVariable } from "./repos.ts";
import type { RepoName } from "./repos.ts";
import type { StackService } from "./stack.ts";

/** Where a repository lives in the workspace, and the checkout its link leads to, both real paths. */
export interface RepoPlace {
  readonly checkout: string | null;
  readonly dir: string;
  readonly repo: RepoName;
}

const isRepo = (name: string): name is RepoName =>
  REPOS.some((repo) => repo === name);

/** Each checkout variable the compose file reads whose repository the table lacks. */
export const unknownVariables = (variables: readonly string[]) =>
  variables.filter(isCheckoutVariable).flatMap((variable) => {
    const repo = repoOfVariable(variable);

    return isRepo(repo) ? [] : [{ repo, variable }];
  });

/** Whether the compose file reads any checkout variable at all. */
export const readsCheckoutVariables = (variables: readonly string[]) =>
  variables.some(isCheckoutVariable);

const within = (file: string, dir: string) =>
  file === dir || file.startsWith(`${dir}/`);

export type PathFault =
  | {
      readonly kind: "missing";
      readonly path: string;
      readonly service: string;
    }
  | {
      readonly kind: "outside";
      readonly path: string;
      readonly place: RepoPlace;
      readonly service: string;
      readonly what: "build context" | "mount";
    };

/**
 * Each build context or bind mount that lies in a repository's directory but
 * not in the checkout its link leads to, and each other build context that is
 * not a directory. Paths are real paths.
 */
export const pathFaults = (
  services: readonly StackService[],
  places: readonly RepoPlace[],
  missing: ReadonlySet<string>
) => {
  const outside = (
    service: string,
    file: string,
    what: "build context" | "mount"
  ) => {
    const place = places.find(({ dir }) => within(file, dir)) ?? null;

    return place === null ||
      (place.checkout !== null && within(file, place.checkout))
      ? []
      : [
          {
            place,
            service,
            what,
            kind: "outside",
            path: file,
          } satisfies PathFault,
        ];
  };

  const contextFaults = (service: string, context: string | null) => {
    if (context === null || !context.startsWith("/")) {
      return [];
    }

    const off = outside(service, context, "build context");

    if (off.length > 0 || !missing.has(context)) {
      return off;
    }

    return [{ service, kind: "missing", path: context } satisfies PathFault];
  };

  return services.flatMap(({ context, mounts, name }) => [
    ...contextFaults(name, context),
    ...mounts.flatMap((mount) => outside(name, mount, "mount")),
  ]);
};
