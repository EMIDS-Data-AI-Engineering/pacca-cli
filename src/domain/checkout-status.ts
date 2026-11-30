export interface CheckoutStatus {
  readonly commit: string | null;
  readonly branch: string | null;
  readonly ahead: number | null;
  readonly behind: number | null;
  readonly state: "clean" | "dirty";
}

const HEADER = /^# (?<name>\S+) (?<value>.*)$/su;

const AHEAD_BEHIND = /^\+(?<ahead>\d+) -(?<behind>\d+)$/u;

const headersOf = (fields: readonly string[]) =>
  new Map(
    fields.flatMap((field) => {
      const groups = HEADER.exec(field)?.groups;

      return groups?.name === undefined || groups.value === undefined
        ? []
        : [[groups.name, groups.value] as const];
    })
  );

const required = (headers: ReadonlyMap<string, string>, name: string) => {
  const value = headers.get(name);

  if (value === undefined) {
    throw new Error(`git status gave no '${name}' header`);
  }

  return value;
};

const countsOf = (value: string | undefined) => {
  if (value === undefined) {
    return { ahead: null, behind: null };
  }

  const groups = AHEAD_BEHIND.exec(value)?.groups;

  if (groups?.ahead === undefined || groups.behind === undefined) {
    throw new Error(`git status gave a 'branch.ab' header of '${value}'`);
  }

  return { ahead: Number(groups.ahead), behind: Number(groups.behind) };
};

export const parseCheckoutStatus = (output: string) => {
  const fields = output.split("\0").filter((field) => field !== "");
  const firstEntry = fields.findIndex((field) => !field.startsWith("# "));

  const headers = headersOf(
    firstEntry === -1 ? fields : fields.slice(0, firstEntry)
  );

  const commit = required(headers, "branch.oid");
  const branch = required(headers, "branch.head");

  return {
    ...countsOf(headers.get("branch.ab")),
    commit: commit === "(initial)" ? null : commit,
    branch: branch === "(detached)" ? null : branch,
    state: firstEntry === -1 ? "clean" : "dirty",
  } satisfies CheckoutStatus;
};
