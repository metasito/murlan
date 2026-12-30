# 0038. The ticket loop is retired

**Status:** Accepted
**Date:** 2026-12-30
**Decided by:** the owner: "I am not using it anymore … cut it, cut all what you dont need and we donMt use"

## Context

The `loop` folder of `tools/` was a supervisor that worked the ticket queue through the night, one Claude process a ticket: it
kept its place through crashes, budgets and compactions, signed evidence of each step, and merged by itself. It
was the largest thing in the repository that was not the game: about sixty modules, their own test suite and two
CI jobs. A session now runs for hours, compacts by itself and starts its own sub-agents, so most of that code
held together what no longer breaks. The owner stopped using it.

## Decision

1. **The supervisor goes**, with its live screen, logs, cost reports, run state, evidence, merge automation,
   settings, picker and prompts. This supersedes ADR-0004, 0010 and 0011.
2. **What was good stays, where its kind of thing lives** (ADR-0036). `tools/agent/`: `agent:check`, the guard
   against commands that destroy work, the tracker, and the worktree and process clean-up. `tools/ci/`: the CI
   verdict and the alert when main goes red. `.claude/`: `/ticket`, one page from picking a ticket to merging it,
   and one `reviewer` agent.
3. **The guard keeps the rules that protect any session**: the ones that held an unattended process to its script
   go with the process.
4. **No Windows job in CI.** It ran two tests, one of an old Git's defect and one of a path conversion
   `tests/tooling/shell.test.ts` checks on any system.

## Consequences

- Nothing works the queue by itself. Several tickets in a row is one session told to, or a scheduled one.
- A merge is made by a person, or by a session the owner told to merge. Nothing merges overnight.
- A new tool that watches, resumes or budgets sessions needs a reason Claude Code's own features do not cover.
