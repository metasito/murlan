# Tools

What CI and the agents run. What a person runs is in `scripts/`.

| Folder | For |
| --- | --- |
| `ci/` | What `.github/workflows/` calls: which jobs a change needs, verdicts, budgets, device helpers |
| `release/` | The guards of a release, and the test of two versions running together |
| `loop/` | The agent loop: the ticket queue, its hooks, and `npm run agent:check` (`docs/agents/loop-harness.md`) |
| `audit/` | The static layer of the full audit (`.claude/commands/audit.md`) |
