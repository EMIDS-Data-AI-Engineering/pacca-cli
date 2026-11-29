const SHORT_CLUSTER_ENDING_IN_C = /^-[A-Za-z]*C$/u;

const consumesNextArg = (flag: string) =>
  flag === "--workspace" || SHORT_CLUSTER_ENDING_IN_C.test(flag);

const findCommandIndex = (args: readonly string[]) => {
  let skipNext = false;

  for (const [index, arg] of args.entries()) {
    if (skipNext) {
      skipNext = false;
      continue;
    }

    if (!arg.startsWith("-")) {
      return index;
    }

    skipNext = consumesNextArg(arg);
  }

  return args.length;
};

export const scanArgs = (args: readonly string[]) => {
  const commandIndex = findCommandIndex(args);
  const command = args[commandIndex] ?? null;
  const ownArgs = command === "compose" ? args.slice(0, commandIndex) : args;

  return { command, json: ownArgs.includes("--json") };
};
