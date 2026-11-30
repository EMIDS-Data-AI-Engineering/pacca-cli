export type ListedWorktree =
  | { readonly kind: "bare"; readonly path: string }
  | {
      readonly kind: "checkout";
      readonly path: string;
      readonly head: string | null;
      readonly branch: string | null;
      readonly locked: boolean;
      readonly prunable: boolean;
    };

const BRANCH_REF = "refs/heads/";

const NO_COMMIT = /^0+$/u;

const attributesOf = (record: readonly string[]) =>
  new Map(
    record.map((field) => {
      const space = field.indexOf(" ");

      return space === -1
        ? [field, ""]
        : [field.slice(0, space), field.slice(space + 1)];
    })
  );

const branchOf = (ref: string | undefined) => {
  if (ref === undefined) {
    return null;
  }

  if (!ref.startsWith(BRANCH_REF)) {
    throw new Error(
      `git worktree list gave a branch outside ${BRANCH_REF}: '${ref}'`
    );
  }

  return ref.slice(BRANCH_REF.length);
};

const worktreeOf = (record: readonly string[]) => {
  const [first = ""] = record;

  if (!first.startsWith("worktree ")) {
    throw new Error(
      `git worktree list gave a record that does not start with its path: '${first}'`
    );
  }

  const attributes = attributesOf(record);
  const path = first.slice("worktree ".length);

  if (attributes.has("bare")) {
    return { kind: "bare", path } satisfies ListedWorktree;
  }

  const head = attributes.get("HEAD") ?? null;

  return {
    path,
    kind: "checkout",
    head: head === null || NO_COMMIT.test(head) ? null : head,
    branch: branchOf(attributes.get("branch")),
    locked: attributes.has("locked"),
    prunable: attributes.has("prunable"),
  } satisfies ListedWorktree;
};

export const parseWorktreeList = (output: string) =>
  output
    .split("\0\0")
    .filter((record) => record !== "")
    .map((record) => worktreeOf(record.split("\0")));
