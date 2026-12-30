# Issue tracker: GitHub

Issues live in GitHub Issues (`metasito/murlan`); `gh` infers the repo inside a clone. The rules
for taking, claiming, reading and releasing work are `docs/agents/RULES.md` 22–28.
Before writing an issue body, a wayfinder operation or
a pull-request triage, read `docs/agents/writing-tickets.md`.

## Labels

The repository is public. Only an `OWNER` or `COLLABORATOR` (`TRUSTED_AUTHORS` in
`tools/agent/tracker.mjs`) gives an agent work: rule 25's read withholds anyone else's words
(`tests/tooling/issueReadsAreTrusted.test.ts`), and an issue they open is the owner's, whatever it carries.
An issue the repository's own workflows file (`github-actions[bot]`) is read, but not its comments: the newest red run's id is in the title.

| Label | Means | Who takes it |
|---|---|---|
| `ready-for-agent` | Specified; every decision is made | `/ticket` |
| `needs-triage`, or no label at all | Not yet a ticket | `/triage` |
| `wayfinder:research` / `prototype` / `grilling` / `task` | A child of a wayfinder map | `/wayfinder` |
| `wayfinder:map` | The map issue itself | nobody |
| `ready-for-human` / `needs-info` / `rejected` | The owner's; wins over `ready-for-agent`. `rejected` stays open (`docs/product/BRIEF.md`) | owner |
| `deferred` | Decided against for now; the owner can lift it. Wins over `ready-for-agent` | owner |
| `in-progress` | Claimed | nobody else |
| `blocked` | Ready and approved, but waiting on something external — a dead CI, an unreleased dependency | nobody yet |
| `size:XS` … `size:XL` | A promise about the diff | — |
| `main-red` | main's CI is red: one open issue, kept by `tools/ci/mainHealth.ts` | `/ticket`, before anything else |
| `workflow-red` | A scheduled workflow red on main, or one GitHub no longer starts (`tools/ci/watch-workflows.ts`): one open per workflow, closed by its first green run | owner |
| `ci-flake` | A test that CI's one retry often has to rescue, or that fails both tries; the owner's to add (rule 53) | `/ticket`, after `main-red` |
| `soak` | The weekly soak (`.github/workflows/soak.yml`), one open per title | — |
| `device-run` | A red scheduled `ios.yml` or `maestro.yml` run, one open per workflow; closed by hand once diagnosed | — |
| `mutation` | A mutation run started by hand (`.github/workflows/mutation.yml`): one open issue of every survivor, another while a run measures nothing | owner |
| `gauntlet` | A piece in a gauntlet round, critiqued blind against a named bar | — |
| `parity` | A red nightly pixel-spec run (`.github/workflows/parity-nightly.yml`), one open issue, commented on each red night | owner |
| `noticed` | One open issue collecting the small defects a session saw outside its ticket, one comment each; the owner promotes what matters | owner |

The **Launch** milestone holds what v1 needs, and only the owner adds to it. `/ticket` takes its
issues before any other `ready-for-agent`. An issue an agent files is never `ready-for-agent`:
the owner decides whether it is work.

- **`blocked` sits alongside `ready-for-agent`, never instead of it.** That label carries a
  decision the owner already made, and removing it to stop a pick is how the decision is lost.
  Take `blocked` off when the dependency returns, and say so on the issue.
- **Blocking between issues lives only in GitHub's native dependencies** — `list` prints
  `issue_dependencies_summary.blocked_by` as `blocked`, and nothing else encodes it. A blocker stated in prose
  on the *other* issue is invisible to it (rule 22).

## Recipes

Every multi-line body goes through `--body-file` (the shell contract, `docs/agents/checks.md`).

```sh
# Read one issue or pull request: rule 25's command.
node tools/agent/tracker.mjs read <n>
node tools/agent/tracker.mjs list --label <label>              # JSON; without --label, labels, milestone and blocked too
node tools/agent/tracker.mjs create --title "<title>" --body-file <file> --label <label> --label size:<size>
node tools/agent/tracker.mjs comment <n> --body-file <file>
node tools/agent/tracker.mjs label <n> --add <label> --remove <label>
node tools/agent/tracker.mjs close <n> --comment "<why>"
node tools/agent/tracker.mjs pr-create --head <branch> --title "<title>" --body-file <file>   # opens a draft
node tools/agent/tracker.mjs pr-edit <pr> --body-file <file>
node tools/agent/tracker.mjs pr-merge <pr>                     # rule 14: marks it ready, merges it

# <db-id> is the database id — gh api repos/{owner}/{repo}/issues/<n> --jq .id — never #<n> or node_id
gh api -X POST repos/{owner}/{repo}/issues/<n>/dependencies/blocked_by -F issue_id=<blocker-db-id>
gh api repos/{owner}/{repo}/issues/<n> --jq .issue_dependencies_summary.blocked_by   # open blockers
gh api -X POST repos/{owner}/{repo}/issues/<map>/sub_issues -F sub_issue_id=<child-db-id>
```

## Picking and claiming

Each kind of work has its command (rule 27). `/triage` and `/wayfinder` run the `mattpocock-skills` skill of
that name, which owns the procedure. That pack's `implement` is not used, since its full-suite run
contradicts rule 2.

- **Pick**: `/ticket` step 1 gives the order. An issue whose blocker is open, or that has `in-progress`, is not free.
- **Claim** (rule 22): add `in-progress` and comment ``Claimed by `<branch>`.``, then read the issue again (rule 25)
  and stand down for an older claim. An open pull request for the ticket is a claim too: finish that one.
- **Release** (rules 26 and 28). Closing the issue ends the claim. Otherwise remove `in-progress`
  — always when relabelling `ready-for-human`. A leftover `in-progress` hides the ticket for good.
- **Stale claim**: `in-progress`, and the branch in the claim comment has no worktree
  (`git worktree list`) and no open pull request. Say so, then claim it.
- **Abandoned branch**: an `agent/<n>-<slug>` branch on origin, in no worktree, with no open pull
  request. Resume it or delete it (`git push origin --delete <branch>`), and say which on the issue.
