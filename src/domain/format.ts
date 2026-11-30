const CONJUNCTION = new Intl.ListFormat("en", { type: "conjunction" });

export const listOf = (items: readonly string[]) => CONJUNCTION.format(items);
