/**
 * Checks on drizzle/ migrations that drizzle-kit and a migrate against an empty
 * database don't make. Pure functions, so they can be tested without git; the
 * CI entry point is scripts/check-migrations.ts.
 */

export type JournalEntry = { tag: string; when: number };

export function parseJournalEntries(json: string): JournalEntry[] {
  const parsed: unknown = JSON.parse(json);
  if (typeof parsed !== 'object' || parsed === null || !Array.isArray((parsed as { entries?: unknown }).entries)) {
    throw new Error(`${JOURNAL_PATH} must contain an entries array.`);
  }

  return (parsed as { entries: unknown[] }).entries.map((entry) => {
    if (typeof entry !== 'object' || entry === null) {
      return { tag: '', when: Number.NaN };
    }

    const record = entry as { tag?: unknown; when?: unknown };
    return {
      tag: typeof record.tag === 'string' ? record.tag : '',
      when: typeof record.when === 'number' ? record.when : Number.NaN,
    };
  });
}

export type Finding = {
  severity: 'error' | 'warning';
  file: string;
  line?: number;
  title: string;
  message: string;
};

const JOURNAL_PATH = 'drizzle/meta/_journal.json';

/**
 * Checks the journal against the migration files and against what production
 * has already applied.
 *
 * drizzle's migrator reads the newest `when` it has recorded once, then applies
 * every journal entry with a later `when`. So an applied entry must never
 * change, and every new entry must be later than everything applied, or
 * production skips it while reporting success.
 *
 * A migration that's new since `base` can already be applied: a branch stacked
 * on one that was squash-merged still carries that branch's migration. Those
 * are recognized by matching `applied`, and the caller checks their SQL.
 *
 * @param base The journal where this change started (merge-base with main, or
 *   the previous push to main). Its entries are already applied or on their way.
 * @param applied The journal of the newest commit production will have applied
 *   before this one (main's tip, or the previous push to main).
 * @param head The journal being checked.
 * @param sqlFileTags The migration file names in drizzle/, without `.sql`.
 */
export function checkJournal(
  base: JournalEntry[],
  applied: JournalEntry[],
  head: JournalEntry[],
  sqlFileTags: string[],
): Finding[] {
  const findings: Finding[] = [];

  for (const [index, entry] of head.entries()) {
    if (typeof entry.tag !== 'string' || entry.tag.trim().length === 0) {
      findings.push({
        severity: 'error',
        file: JOURNAL_PATH,
        title: 'Invalid journal entry',
        message: `Journal entry at index ${index} is missing a valid tag.`,
      });
    }

    if (typeof entry.when !== 'number' || !Number.isFinite(entry.when)) {
      const label = typeof entry.tag === 'string' && entry.tag.trim().length > 0 ? entry.tag : `index ${index}`;
      findings.push({
        severity: 'error',
        file: JOURNAL_PATH,
        title: 'Invalid journal entry',
        message: `Journal entry ${label} is missing a finite numeric "when" timestamp. Drizzle skips entries without one against an existing database.`,
      });
    }
  }

  if (findings.length > 0) {
    return findings;
  }

  const journalTags = new Set(head.map((entry) => entry.tag));

  // A journal entry without a file needs no check here: migrating fails on it.
  for (const tag of sqlFileTags) {
    if (!journalTags.has(tag)) {
      findings.push({
        severity: 'error',
        file: `drizzle/${tag}.sql`,
        title: 'Migration not in journal',
        message: `drizzle/${tag}.sql has no entry in ${JOURNAL_PATH}, so it will never run. Regenerate it with bun run db:generate.`,
      });
    }
  }

  const appliedWhen = new Map(applied.map((entry) => [entry.tag, entry.when]));
  const editedBaseEntries = base.filter(
    (entry, index) => head[index]?.tag !== entry.tag || head[index]?.when !== entry.when,
  );
  const editedAppliedEntries = head
    .slice(base.length)
    .filter((entry) => appliedWhen.has(entry.tag) && appliedWhen.get(entry.tag) !== entry.when);
  const changed = [...editedBaseEntries, ...editedAppliedEntries];
  if (changed.length > 0) {
    findings.push({
      severity: 'error',
      file: JOURNAL_PATH,
      title: 'Applied journal entry changed',
      message: `The journal entry for ${changed[0].tag} was already on main and has been changed, removed, or reordered. Production decides what to run from these entries, so restore them from main and add new migrations after them.`,
    });
    return findings;
  }

  const latestApplied = applied.reduce<JournalEntry | undefined>(
    (latest, entry) => (latest && latest.when >= entry.when ? latest : entry),
    undefined,
  );
  if (!latestApplied) return findings;

  for (const entry of head.slice(base.length)) {
    if (!appliedWhen.has(entry.tag) && entry.when <= latestApplied.when) {
      findings.push({
        severity: 'error',
        file: JOURNAL_PATH,
        title: 'Migration would be skipped',
        message: `${entry.tag} was generated at ${new Date(entry.when).toISOString()}, which isn't later than ${latestApplied.tag} (${new Date(latestApplied.when).toISOString()}) on main. Production's migrate would skip it and report success. Rebase onto main, delete this migration, and generate it again.`,
      });
    }
  }

  return findings;
}

type Rule = {
  pattern: RegExp;
  reason: string;
  /** Only flag statements on tables that already exist, since an empty new table can't hold conflicting rows. */
  existingTablesOnly?: boolean;
  /** Skip statements matching this, such as a NOT NULL column that has a default. */
  unless?: RegExp;
};

const RULES: Rule[] = [
  {
    pattern: /\bDROP\s+(TABLE|COLUMN|SCHEMA|TYPE|VIEW|MATERIALIZED\s+VIEW)\b/i,
    reason: 'deletes data',
  },
  { pattern: /\bTRUNCATE\b/i, reason: 'deletes data' },
  { pattern: /\bDELETE\s+FROM\b/i, reason: 'deletes rows' },
  {
    pattern: /\bALTER\s+COLUMN\s+\S+\s+(SET\s+DATA\s+)?TYPE\b/i,
    reason: 'rewrites column data, which can fail or lose precision',
  },
  { pattern: /\bSET\s+NOT\s+NULL\b/i, reason: 'fails if existing rows hold NULL' },
  {
    pattern: /\bADD\s+COLUMN\b.*\bNOT\s+NULL\b/i,
    unless: /\bDEFAULT\b/i,
    existingTablesOnly: true,
    reason: 'adds a NOT NULL column with no default, which fails if the table has rows',
  },
  {
    pattern: /\bCREATE\s+UNIQUE\s+INDEX\b|\bADD\s+CONSTRAINT\s+\S+\s+UNIQUE\b/i,
    existingTablesOnly: true,
    reason: 'adds a uniqueness rule, which fails if existing rows have duplicates',
  },
  {
    pattern: /\bFOREIGN\s+KEY\b/i,
    existingTablesOnly: true,
    reason: 'adds a foreign key, which fails if existing rows reference missing ones',
  },
  {
    pattern: /\bRENAME\b/i,
    reason: 'breaks the app version still serving traffic until the deploy finishes',
  },
];

const TABLE_NAME = String.raw`(?:"?\w+"?\.)?"?(\w+)"?`;
const CREATED_TABLE = new RegExp(String.raw`\bCREATE\s+TABLE\s+(?:IF\s+NOT\s+EXISTS\s+)?${TABLE_NAME}`, 'gi');
const TARGET_TABLE = new RegExp(String.raw`\b(?:ALTER\s+TABLE|ON)\s+(?:ONLY\s+)?${TABLE_NAME}`, 'i');

/**
 * Finds statements in a new migration that delete data, can fail on data that
 * already exists, or break the app version serving traffic during the deploy.
 * These are warnings: some are intended, but each needs a deliberate look.
 */
export function findRiskyStatements(file: string, sql: string): Finding[] {
  const createdTables = new Set([...sql.matchAll(CREATED_TABLE)].map((match) => match[1].toLowerCase()));
  const findings: Finding[] = [];

  sql.split('\n').forEach((text, index) => {
    const statement = text.replace('--> statement-breakpoint', '').trim();
    for (const rule of RULES) {
      if (!rule.pattern.test(statement) || rule.unless?.test(statement)) continue;
      const table = TARGET_TABLE.exec(statement)?.[1]?.toLowerCase();
      if (rule.existingTablesOnly && table && createdTables.has(table)) continue;
      findings.push({
        severity: 'warning',
        file,
        line: index + 1,
        title: 'Risky migration statement',
        message: `This statement ${rule.reason}: ${statement}`,
      });
    }
  });

  return findings;
}
