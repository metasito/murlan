# Tools

What CI and the agents run. What a person runs is in `scripts/`.

| Folder | For |
| --- | --- |
| `ci/` | What `.github/workflows/` calls: which jobs a change needs, verdicts, budgets, device helpers |
| `release/` | The release itself (`release.mjs`, which a person runs too: `npm run release`), its guards, and the test of two versions running together |
| `agent/` | `npm run agent:check` and `test:related`, the guard on shell commands, the issue tracker over REST, worktree and process clean-up |
| `audit/` | The static layer of the full audit (`.claude/commands/audit.md`) |
