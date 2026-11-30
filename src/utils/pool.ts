export const mapInPool = async <Item, Value>(
  items: readonly Item[],
  size: number,
  work: (item: Item) => Promise<Value>
) => {
  const queue = items.entries();
  const values: Value[] = [];
  const failures: unknown[] = [];

  const worker = async () => {
    for (const [index, item] of queue) {
      if (failures.length > 0) {
        return;
      }

      try {
        // oxlint-disable-next-line no-await-in-loop -- a worker takes the next item only once its last one is done, which is what caps the pool
        values[index] = await work(item);
      } catch (error) {
        failures.push(error);
      }
    }
  };

  await Promise.all(
    Array.from({ length: Math.min(size, items.length) }, async () => {
      await worker();
    })
  );

  if (failures.length > 0) {
    throw failures[0];
  }

  return values;
};
