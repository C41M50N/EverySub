import { describe, expect, it } from 'vitest';

import { checkJournal, findRiskyStatements, parseJournalEntries, type JournalEntry } from './migration-checks';

const applied: JournalEntry[] = [
  { tag: '0000_init', when: 1000 },
  { tag: '0001_users', when: 2000 },
];
const tags = (entries: JournalEntry[]) => entries.map((entry) => entry.tag);

describe('checkJournal', () => {
  it('passes a new migration generated after everything applied', () => {
    const head = [...applied, { tag: '0002_subscriptions', when: 3000 }];

    expect(checkJournal(applied, applied, head, tags(head))).toEqual([]);
  });

  it('fails a migration production would skip because main applied a newer one first', () => {
    const mergeBase = applied.slice(0, 1);
    const head = [...mergeBase, { tag: '0001_subscriptions', when: 1500 }];

    const [finding] = checkJournal(mergeBase, applied, head, tags(head));

    expect(finding).toMatchObject({ severity: 'error', title: 'Migration would be skipped' });
  });

  it('treats a migration already applied on main as applied, unless its entry differs', () => {
    // A branch stacked on one that was squash-merged: main has 0001_users, and
    // the branch still carries it after its merge-base.
    const mergeBase = applied.slice(0, 1);
    const head = [...applied, { tag: '0002_subscriptions', when: 3000 }];
    const edited = [mergeBase[0], { tag: '0001_users', when: 2500 }, { tag: '0002_subscriptions', when: 3000 }];

    expect(checkJournal(mergeBase, applied, head, tags(head))).toEqual([]);
    expect(checkJournal(mergeBase, applied, edited, tags(edited))).toMatchObject([
      { title: 'Applied journal entry changed' },
    ]);
  });

  it('fails when an applied entry changes', () => {
    const head = [applied[0], { tag: '0001_users', when: 9000 }];

    expect(checkJournal(applied, applied, head, tags(head))).toMatchObject([
      { title: 'Applied journal entry changed' },
    ]);
  });

  it('fails a migration file the journal does not list', () => {
    const findings = checkJournal(applied, applied, applied, [...tags(applied), '0002_orphan']);

    expect(findings).toMatchObject([{ title: 'Migration not in journal', file: 'drizzle/0002_orphan.sql' }]);
  });

  it('fails when a journal entry is missing a finite numeric timestamp', () => {
    const parsed = parseJournalEntries(
      JSON.stringify({
        entries: [...applied, { tag: '0002_missing_when' }],
      }),
    );

    const findings = checkJournal(applied, applied, parsed, [...tags(applied), '0002_missing_when']);

    expect(findings).toMatchObject([
      {
        severity: 'error',
        file: 'drizzle/meta/_journal.json',
        title: 'Invalid journal entry',
      },
    ]);
  });
});

describe('findRiskyStatements', () => {
  function reasons(sql: string) {
    return findRiskyStatements('drizzle/0002_x.sql', sql).map((finding) => finding.message.split(':')[0]);
  }

  it('flags statements that delete data or break the running app', () => {
    expect(
      reasons(
        [
          'ALTER TABLE "user" DROP COLUMN "bio";--> statement-breakpoint',
          'DELETE FROM "session";--> statement-breakpoint',
          'ALTER TABLE "user" RENAME COLUMN "name" TO "full_name";',
        ].join('\n'),
      ),
    ).toEqual([
      'This statement deletes data',
      'This statement deletes rows',
      'This statement breaks the app version still serving traffic until the deploy finishes',
    ]);
  });

  it('flags data-dependent constraints only on tables that already exist', () => {
    const sql = [
      'CREATE TABLE "subscription" (',
      '\t"id" text PRIMARY KEY NOT NULL,',
      '\t"user_id" text NOT NULL',
      ');',
      '--> statement-breakpoint',
      'ALTER TABLE "user" ADD COLUMN "plan" text NOT NULL;--> statement-breakpoint',
      'ALTER TABLE "user" ADD COLUMN "tier" text DEFAULT \'free\' NOT NULL;--> statement-breakpoint',
      'ALTER TABLE "subscription" ADD CONSTRAINT "subscription_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade;--> statement-breakpoint',
      'ALTER TABLE "session" ADD CONSTRAINT "session_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id");--> statement-breakpoint',
      'CREATE UNIQUE INDEX "subscription_slug_idx" ON "subscription" USING btree ("slug");--> statement-breakpoint',
      'CREATE UNIQUE INDEX "user_email_idx" ON "user" USING btree ("email");',
    ].join('\n');

    const findings = findRiskyStatements('drizzle/0002_x.sql', sql);

    expect(findings.map((finding) => finding.line)).toEqual([6, 9, 11]);
  });
});
