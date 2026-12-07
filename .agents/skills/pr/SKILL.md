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

## QA

**[Screenshot title]** • _Before_
[screenshot]

**[Screenshot title]** • _After_
[screenshot]

**[Video title]**: [brief description of what the video shows]
[video]
```

This is a shape, not a template. Drop a section with nothing to say, such as QA for a change with no visible effect, and add one when a reviewer needs it.

## What changes

- Describe the product, not the code: what someone using EverySub now sees or can do differently.
- Mention internals only when a reviewer needs them to judge the change.

## QA

- Title each screenshot and video with the part of the app it shows, such as **Subscription table** or **Notification settings**. Use **Overview** for a video that walks through the whole change.
- For static content changes, include before and after screenshots of the same state, with the same title.
- Record videos of the after state only. Never record a before video.
- Add before screenshots for other changes only when they help the reviewer.

## Leave out

- Verification details, such as video aspect ratio or encoding, or that typecheck, lint, tests, the build, or CI passed.
- File-by-file lists of changes.
