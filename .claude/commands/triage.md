---
description: Convert one unspecified issue into a ticket an agent can execute — size, labels, and a body that stands on its own.
argument-hint: "[loop]"
allowed-tools: Read, Grep, Glob, Write, Skill, Bash(node tools/agent/tracker.mjs:*), Bash(gh issue:*), Bash(gh pr:*), Bash(gh api:*)
---
Every rule you follow while doing this is in `docs/agents/RULES.md` — read it first.

Triage one issue. `$ARGUMENTS` empty: **one issue, then stop**. `loop`: **issue after
issue** until none is left or the user says stop; say which.

1. **Pick.** The number you were given, else the oldest from
   `node tools/agent/tracker.mjs list --label needs-triage`, then any issue `list` prints with no label.
2. **Claim before the first write** — `docs/agents/issue-tracker.md` → *Picking and claiming*.
3. **Verify the issue's claims against the code before sizing it.** An issue describing a defect
   that is already fixed gets corrected or closed, not sized.
4. **Read the `mattpocock-skills` triage skill and follow it.** The Skill tool refuses it, so `ls`
   `~/.claude/plugins/cache/claude-plugins-official/mattpocock-skills/*/skills/engineering/triage/SKILL.md`
   and read the newest version. It owns the state machine, the roles, the
   bot-generated disclaimer and the agent-brief format. The body follows `docs/agents/writing-tickets.md` →
   *Writing an issue body an agent can execute*; multi-line `gh` bodies go through `--body-file`
   (`docs/agents/issue-tracker.md` → *Recipes*).
5. **Release.** Remove `needs-triage`, then `in-progress`: a claim left behind hides the
   issue for good. Triage closes nothing
   on its own — a `rejected` issue stays open (`docs/product/BRIEF.md`).
6. **Report**, per issue, two lines: the number and what it asked for, then the label and size it
   got and why.

Triage produces a ticket, not a change: no code, no pull request. What only the owner can decide
is `ready-for-human`, carrying the options you considered, not just the question.
