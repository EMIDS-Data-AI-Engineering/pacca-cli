/**
 * Hands each row on in the order of its index, as soon as it and every row
 * before it are done.
 */
export const inOrder = <Row>(count: number, emit: (row: Row) => void) => {
  const waiting = new Map<number, Row>();
  let next = 0;

  return (index: number, row: Row) => {
    if (index < next || index >= count || waiting.has(index)) {
      throw new Error(`row ${index} is not one that is still to come`);
    }

    waiting.set(index, row);

    for (
      let ready = waiting.get(next);
      ready !== undefined;
      ready = waiting.get(next)
    ) {
      waiting.delete(next);
      next += 1;
      emit(ready);
    }
  };
};
