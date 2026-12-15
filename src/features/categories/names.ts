export const STARTER_CATEGORY_NAMES = [
  'Entertainment',
  'Productivity',
  'Health',
  'Finance',
  'Education',
  'Utilities',
  'Miscellaneous',
] as const;

/** Matches the DB `lower(name)` uniqueness constraint. */
export function toCategoryNameKey(name: string): string {
  return name.toLowerCase();
}

export function dedupeCategoryNames(names: Iterable<string>): string[] {
  const namesByKey = new Map<string, string>();

  for (const name of names) {
    const key = toCategoryNameKey(name);

    if (!namesByKey.has(key)) {
      namesByKey.set(key, name);
    }
  }

  return [...namesByKey.values()];
}
