---
name: pr
description: Write or revise an EverySub pull request body. Use whenever creating a PR, editing a PR description, or adding QA screenshots or videos to one.
---

# PR bodies

A PR body helps reviewers understand the change quickly. Keep it short. It is not an essay.

Where this skill and the general `pr-writing` skill disagree, follow this one.

## Structure

A typical body:

```markdown
[One or two short paragraphs on the purpose of the change and why it matters.]

## What changes

[What changed in the app, as a user or reviewer would experience it. Not a list of files. Use whatever formatting reads best.]

## Merge risk

**Low** / **Medium** / **High** — [One sentence on blast radius and reversibility.]

- [Only concrete risks, sensitive areas touched, rollback caveats, or verification gaps. Omit bullets when there are none.]

## QA

**Overview**: [brief description of what the video shows]

[video]

**[Screenshot title]**
[screenshot]

**[Screenshot title]** • _Before_
[screenshot]

**[Screenshot title]** • _After_
[screenshot]

## Diff

| Category  |        LoC |
| --------- | ---------: |
| Code      | +142 / -38 |
| UI Code   |  +84 / -12 |
| Data      |   +14 / -2 |
| Tests     | +210 / -15 |
| Generated | +480 / -20 |
```

This is a shape, not a template. Drop a section with nothing to say, such as QA for a change with no visible effect, and add one when a reviewer needs it.

## What changes

- Describe the product, not the code: what someone using EverySub now sees or can do differently.
- Mention internals only when a reviewer needs them to judge the change.
- Name domain concepts the way [PRODUCT.md](../../../PRODUCT.md) names them.

## Merge risk

Give the reviewer an honest triage signal—**Low**, **Medium**, or **High**—followed by one sentence summarizing blast radius and reversibility. Add short bullets only for concrete risk factors worth scrutinizing; a low-risk PR should usually be a single line.

Evaluate four areas when choosing the rating and deciding what to flag:

- **Blast radius & sensitive areas:** Wide changes or sensitive paths carry outsized risk regardless of diff size—auth and sessions, user privacy and data isolation, billing/Polar webhooks and Pro plan limits, database migrations, Railway/deploy/env/CI config, scheduled jobs and notification delivery (email, Discord, webhooks, URL safety/signing), Smart Import AI prompts or usage limits, and dependency changes.
- **Reversibility:** Whether rollback is a plain git revert (two-way door) or requires migration rollbacks, data cleanup, or external changes (one-way door).
- **Verification gaps:** What could not be verified end-to-end (for example, live Polar checkout or webhooks, live Resend, Discord, or webhook delivery, live OpenAI Smart Import calls, scheduled job runs on Railway, or untested edge cases). Never pad this with passing checks.
- **Failure visibility:** Any path where a regression could fail silently (swallowed errors, quiet fallbacks, or stalled scheduled jobs) instead of surfacing clearly.

## QA

Capture PR media on the final commit using a throwaway/test account and fictional data—never real personal data or stale pre-fix runs.

- **Ordering & curation:** Lead with an **Overview** video when one helps (for multi-step flows or interactions), followed by key screenshots (for static states or 2× visual detail). Curate to the states that add information rather than dumping every screen.
- **Titles & captions:** Title each screenshot and video with the part of the app it shows, such as **Subscription table** or **Notification settings**. Use **Overview** for a video that walks through the whole change. Add a brief visible note beneath a screenshot title when the change is subtle rather than hiding context in image alt text.
- **Videos:** Record videos of the after state only—never a before video. Put each video URL on its own paragraph (with a blank line above it) so GitHub embeds it as a player.
- **Before and after:** For static content changes, include before and after screenshots of the same state, with the same title; add before screenshots for other changes only when they help the reviewer. Stack pairs vertically (not in a side-by-side table), and use `• _Before_` / `• _After_` only for pairs—omit `• _After_` on standalone screenshots.

## Diff

End the PR body with a compact LoC table so reviewers can tell at a glance how much of the diff is core logic versus UI, data, docs, tests, or generated churn.

Compute exact counts from `git diff --numstat <base>...HEAD` (never estimate). Skip binary files (`-`), omit categories with zero changes, and classify each file by the first matching rule below so no file is double-counted:

1. **Generated:** `drizzle/**`, `*.gen.ts`, `env.d.ts`, `bun.lock`, and other tool-generated files.
2. **Tests:** `*.test.*`, `*.spec.*`, `src/test/**`, `e2e/**`, `fixtures/**`, `**/__fixtures__/**`, and test/eval fixture modules (`scripts/smart-import-eval.ts`).
3. **UI Code:** `*.tsx`, `*.jsx`, `*.css`, `*.html`, `*.svg`.
4. **Data:** `*.json`, `*.jsonc`, `*.yml`, `*.yaml`, `*.toml`, `.env.schema`, and config dotfiles (`.gitignore`, `.dockerignore`).
5. **Docs:** `*.md`, `*.mdx`.
6. **Code:** all other hand-written source and script files (`*.ts`, `*.js`, `*.mjs`, `*.cjs`, `*.sh`, `Dockerfile`, etc.).

List non-zero rows in display order: **Code**, **UI Code**, **Data**, **Docs**, **Tests**, **Generated**.

## Leave out

- Verification details, such as video aspect ratio or encoding, or that typecheck, lint, tests, the build, or CI passed (note only genuine verification gaps under **Merge risk**).
- File-by-file lists of changes.
- Empty risk checklists or category scores when a category has nothing to flag.
