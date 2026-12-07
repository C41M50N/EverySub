/**
 * CI check for drizzle/ migrations. Run by the migrations job in
 * .github/workflows/ci.yml.
 *
 *   bun scripts/check-migrations.ts <base> <applied>
 *
 * <base> is the commit this change started from: the merge-base with main, or
 * the previous push to main. <applied> is the newest commit production will
 * have migrated to before this one: main's tip, or the previous push to main.
 *
 * Errors fail the check. Warnings are annotations to review.
 */
import { execFileSync } from 'node:child_process';
import { appendFileSync, readdirSync, readFileSync } from 'node:fs';

import { checkJournal, findRiskyStatements, type Finding, type JournalEntry } from './migration-checks';

const [base, applied] = process.argv.slice(2);
if (!base || !applied) {
  console.error('Usage: bun scripts/check-migrations.ts <base> <applied>');
  process.exit(2);
}

function git(...args: string[]): string {
  return execFileSync('git', args, { encoding: 'utf8' });
}

function parseJournal(json: string): JournalEntry[] {
  const journal = JSON.parse(json) as { entries: JournalEntry[] };
  return journal.entries.map(({ tag, when }) => ({ tag, when }));
}

function journalAt(commit: string): JournalEntry[] {
  try {
    const json = execFileSync('git', ['show', `${commit}:drizzle/meta/_journal.json`], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    });
    return parseJournal(json);
  } catch {
    // The commit predates the journal.
    return [];
  }
}

/** Migration files changed between base and HEAD, as [status, path] pairs. */
function changedMigrations(filter: string): string[][] {
  return git('diff', '--name-status', '--no-renames', `--diff-filter=${filter}`, base, 'HEAD', '--', 'drizzle/*.sql')
    .split('\n')
    .filter(Boolean)
    .map((line) => line.split('\t'));
}

const appliedJournal = journalAt(applied);
const appliedTags = new Set(appliedJournal.map((entry) => entry.tag));

const findings: Finding[] = checkJournal(
  journalAt(base),
  appliedJournal,
  parseJournal(readFileSync('drizzle/meta/_journal.json', 'utf8')),
  readdirSync('drizzle')
    .filter((name) => name.endsWith('.sql'))
    .map((name) => name.slice(0, -'.sql'.length)),
);

for (const [status, path] of changedMigrations('MD')) {
  findings.push({
    severity: 'error',
    file: path,
    title: 'Applied migration changed',
    message: `${path} was already on main (git status ${status}), so production has applied it. Add a new migration instead of changing this one.`,
  });
}

for (const [, path] of changedMigrations('A')) {
  const sql = readFileSync(path, 'utf8');
  const tag = path.slice('drizzle/'.length, -'.sql'.length);

  // New since base but already on main, as on a branch stacked on one that was
  // squash-merged. Production ran main's copy, so this one must match it.
  if (appliedTags.has(tag)) {
    if (sql !== git('show', `${applied}:${path}`)) {
      findings.push({
        severity: 'error',
        file: path,
        title: 'Applied migration changed',
        message: `${path} differs from the copy on main, which production has applied. Restore main's version and add a new migration instead.`,
      });
    }
    continue;
  }

  findings.push(...findRiskyStatements(path, sql));
}

for (const finding of findings) {
  const location = finding.line ? `file=${finding.file},line=${finding.line}` : `file=${finding.file}`;
  console.log(`::${finding.severity} ${location},title=${finding.title}::${finding.message}`);
}

const warnings = findings.filter((finding) => finding.severity === 'warning');
if (warnings.length > 0 && process.env.GITHUB_STEP_SUMMARY) {
  const rows = warnings.map(
    (finding) => `| \`${finding.file}\` | ${finding.line ?? ''} | ${finding.message.replaceAll('|', '\\|')} |`,
  );
  appendFileSync(
    process.env.GITHUB_STEP_SUMMARY,
    [
      '## Risky migration statements',
      '',
      "Review these before merging. They don't fail the check.",
      '',
      '| File | Line | Statement |',
      '| --- | ---: | --- |',
      ...rows,
      '',
    ].join('\n'),
  );
}

const errorCount = findings.length - warnings.length;
console.log(`${errorCount} error(s), ${warnings.length} warning(s).`);
process.exit(errorCount > 0 ? 1 : 0);
