/**
 * Stable React list keys for items without an id (AI-generated tips, bullet lists, table rows).
 * The key is derived from the content, with an occurrence counter so repeated values stay unique
 * and a list item keeps its key when unrelated items are inserted before it.
 */
export function contentKeys<T>(items: readonly T[], toText: (item: T) => string = String): string[] {
  const used = new Set<string>();
  const counts = new Map<string, number>();
  return items.map((item) => {
    const text = toText(item);
    let count = counts.get(text) ?? 0;
    let key = count === 0 ? text : `${text}#${count}`;
    // Content that itself looks like "x#1" could clash with a generated suffix; skip taken keys.
    while (used.has(key)) key = `${text}#${++count}`;
    counts.set(text, count + 1);
    used.add(key);
    return key;
  });
}

/** Pairs each item with its content key: `withContentKeys(tips).map(({ key, item }) => ...)`. */
export function withContentKeys<T>(
  items: readonly T[],
  toText: (item: T) => string = String,
): { key: string; item: T }[] {
  const keys = contentKeys(items, toText);
  return items.map((item, index) => ({ key: keys[index]!, item }));
}
