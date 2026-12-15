const PG_UNIQUE_VIOLATION = '23505';

export function isUniqueViolation(error: unknown, constraint: string): boolean {
  // Drizzle wraps pg driver errors in DrizzleQueryError, so walk the cause chain.
  for (let current = error; current instanceof Error; current = current.cause) {
    if (
      'code' in current &&
      current.code === PG_UNIQUE_VIOLATION &&
      'constraint' in current &&
      current.constraint === constraint
    ) {
      return true;
    }
  }

  return false;
}
