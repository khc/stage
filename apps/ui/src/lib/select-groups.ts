// The options of a select as labelled groups, in the order each group's key first appears.
export const groupOptions = <T>(
  options: readonly T[],
  groupOf: (option: T) => string,
): { label: string; options: T[] }[] => {
  const groups = new Map<string, T[]>();
  for (const option of options) {
    const key = groupOf(option);
    groups.set(key, [...(groups.get(key) ?? []), option]);
  }
  return [...groups].map(([label, grouped]) => ({ label, options: grouped }));
};
