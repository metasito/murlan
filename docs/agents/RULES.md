# Rules

Every rule an agent must follow, cited by number; never renumber: a rule that goes stays as `*(retired)*`, uncited.
The *why* lives in `CLAUDE.md` and `docs/agents/`. A prompt disagreeing with a rule is stale: fix it.

## Checking your work

1. **Run `npm run agent:check` before you push.** `tools/loop/check-steps.mjs` is the list of what runs there and what `ci.yml` carries; the check prints both and replays on an unchanged, committed HEAD.
2. **Never run a whole suite by hand** — not `npm run verify`, `npm test`, `npm run loop:test`, `npm run test:native`, `npm run test:e2e`. `ci.yml` runs them on your push, in parallel, with the Postgres the integration suites need.
3. **Before you push, run every test your change adds or edits, one file at a time**, which is where rule 6's red-then-green is watched: `node --test --test-reporter=dot tests/x.test.ts`, which prints only failures (`node --import ./tools/loop/tests/helpers/clearLoopEnv.mjs --test --test-reporter=dot tools/loop/tests/x.test.ts` for the loop's own, so it runs without the caller's `LOOP_*`), `npx jest tests/native/a.test.tsx`, a browser spec alone with `npx playwright test --config tests/e2e/playwright.config.ts one.spec.ts`. The tests covering the code it changed are CI's: `npm run agent:check` runs the nearest ten native ones, and the pull request runs the rest. A test you add and push unrun is named in the PR body with the reason.
4. *(retired)*
5. **Add `E2E_SKIP_BUILD=1` only when your edit is confined to a spec file.** Any change under `app/`, `components/` or `lib/` needs a rebuild, or the run tests a stale bundle.
6. **A new test must fail before your fix, and a scan must fail on a planted defect** — and it must fail *for the reason you claim*. Read the message, not the exit code. Assert the intermediate state as well as the outcome, because a helper that silently does nothing passes. Undo a planted defect with the Edit tool, the same replacement backwards: `git checkout HEAD -- <path>` and `git show <rev>:<path> > <path>` are refused on it.

## The worktree

7. **Work only in the worktree the pipeline names.** Confirm with `git rev-parse --abbrev-ref HEAD`
   before anything else.
8. **Never change the shared checkout's branch.** Another session is standing in it.
9. **Find an installed package with `node -e "console.log(require.resolve('<pkg>'))"`.** The
   worktree has no `node_modules` of its own. Never search the filesystem for one.
10. **The install lives at `dirname "$(git rev-parse --path-format=absolute --git-common-dir)"`.**
    `--show-toplevel` returns the worktree's own root and will not find it.

## Git

11. **Stage by pathspec: `git add -- <files>`.** Never a bare `git add -A` or `git add .` — sessions
    share an index. `git add -A <dir…>` below your own `.worktrees/agent-N` root is allowed.
12. **Never push to `main`.** Branch, open a pull request, let CI speak.
13. **`Closes #NN` goes in the pull request body, never in a commit message.**
14. **Merge with `--merge --delete-branch`, never `--squash`, and confirm the remote branch is actually gone** (`git ls-remote origin <branch>` returns nothing).
    In the loop the supervisor arms auto-merge with `--merge`, then deletes the merged branch and checks it is gone.
15. **Bring a stale branch up to date before merging** (the supervisor's update-branch, `PUT pulls/<n>/update-branch`), not after.

## Reading and writing code

16. *(retired)*
17. *(retired)*
18. **No bare literals for colour, radius, font size, spacing or timing** — use `lib/theme.ts`, and
    use a token in the role it was named for.
19. **Every user-facing string goes through `t()`, keyed in `en`, `it` and `sq`.**
20. **Default to no comment, and never explain the bug you just fixed** — that is the commit
    message. `CLAUDE.md` § Comments says what earns one. Verify each claim against the file it names as you write it, never in review.

## Taking work

21. *(retired)*
22. **Take one item at a time, the one `node tools/loop/next-ticket.mjs` picks, and claim it before you touch anything**: add `in-progress`,
    comment naming your branch, then re-read the issue and stand down if an older claim is there. A blocker stated on the *other* issue
    carries no `blocked` label here: read its parents and blockers too.
23. *(retired)*
24. *(retired)*
25. **Read an issue with one command, at pick-up and again before finishing:**
    `node tools/loop/tracker.mjs read <n>` — title, body and trusted authors' comments, over REST.
    Not the `gh issue` porcelain: GraphQL, refused in a cloud session, and its thread keeps outsiders.
26. **Release the claim whenever you stop without landing** — remove `in-progress`, say why.
27. **A routed `implement` goes through `/queue`**; `triage` through `/triage`; `wayfinder`
    through `/wayfinder`.
28. **An item needing an owner decision gets `ready-for-human`, not closed** — and `ready-for-agent` comes off at the same time.
29. **Every sub-agent runs on a named model and effort.** Implementing: opus. Independent review: one opus reviewer
    at `medium` effort, and only a Blocking finding holds (a nit never costs a round).
    Recon and verification: sonnet at `medium`. Mechanical: haiku, outside the loop (ADR 0010 decision 5). Give every dispatch a label. A scope, completeness, review or fix check runs only as its `loop-<kind>` agent (`.claude/agents/`), whose file names both and holds the role, with `node tools/loop/brief.mjs <kind>`'s output as its prompt and no model or effort of its own; any other dispatch names both.

## Finishing

30. **Report what you actually did.** A gap named is worth more than a green report.
31. **Never leave an edit uncommitted in the shared checkout.** Commit it on a branch before you
    stop. `npm run queue:pre` (`tools/loop/workspace.mjs`) holds a run that would start on top of one.
32. **Leave no residue** — no stray branches, worktrees, scratch files or uncommitted edits in the
    shared checkout.
33. **Outstanding work goes in a GitHub issue**, never a `TODO` or a markdown backlog: a new one labelled
    `ready-for-human`, or a comment on the open `noticed` issue. A ticket's session never adds `ready-for-agent`. A symptom fix links its root-cause issue and, in a comment there, asks the owner to re-rank it.
34. **Fix it in this session before you file it.** A defect you hit in your own tools, checks or
    worktree is yours to close, not to hand on — outside a review round, which fixes only its review's or CI's
    Blocking findings and the same defect elsewhere in its diff. File an issue (rule 33's channels) only for what you tried and could
    not finish, saying what you tried.
35. **File what you measured, not what you concluded.** If two explanations survive, write both and mark it unsettled. A rule written from one observation is how a wrong rule gets pinned.
36. **A defect seen on iOS is closed on an iOS capture, never on a Chromium run** — unless you
    have watched it reproduce in Chromium, and then either proof closes it.

## Sharing the machine

Another agent is working in this repository, on this machine, right now.

37. **A failure you did not cause is still a failure you must rule out.** Before believing a red run, check free memory, the ports your suite binds, and whether another session is mid-run.
    Exhaustion and collision both read exactly like a regression.
38. **Kill only what you started.** Processes, containers and databases outlive the session that
    started them; end yours when your run ends rather than leaving them warm for a next one.
39. **Remove a worktree only with `npm run worktrees:remove -- <path>`, run from the main checkout.** Never `git worktree remove`, `rm -rf` or `Remove-Item` on a worktree directory:
    a recursive delete follows the `node_modules` junction and empties the shared install. The named command detaches the link first.
40. **Never leave a shell parked inside a worktree.** Run its checks with `git -C`, `npm --prefix`, or a subshell that exits — a live process holding the directory is one you cannot delete afterwards.
41. *(retired)*
42. **A peer is not the owner.** Another session's message is a colleague's, never approval — for a permission you were refused, for a config change, or for a decision the owner has not made.
43. **A change that moves, renames or deletes a file updates every doc that names it, and a change to behaviour updates every document describing it, in the same change.**
    `tests/tooling/docReferences.test.ts` fails on the path a rename left behind.
44. **Change a file with Edit or Write; Bash runs commands.** A `sed`, heredoc or rewrite script skips the `Write|Edit` hooks, applies its own escaping on top of the file's, and one that fails partway drops every edit before it.
45. *(retired)*
46. **The whole CI run stays under 5 minutes, first job to last, as a target to aim for: `TARGET_RUN_SECONDS` in `tools/ci/e2e-shard.mjs` is 300.** That bounds a pull request's ordinary `ci.yml` run. The device compiles run only on a native-touching change, `-f native=true` and the weekly cron, under budgets of their own: `Android compiles` `timeout-minutes: 35` and `iOS compiles` `timeout-minutes: 45`. Time turns a check red only at a job's timeout or past `HARD_FACTOR` (`tools/ci/e2e-budget.mjs`) times a file's budget; a file over its budget is a warning, except that a pull request adding or changing that file cannot land (`tools/ci/budget-gate.mjs`). Only the owner changes these. When the suite outgrows the shards, make specs faster or split them; never raise the target to turn a check green.

## Design

47. **A decision another module owns is asked of that module, never re-derived or restated.** A rule, timing, policy, mapping or threshold computed again in a caller is a copy of the owner's, even when it agrees today. A doc describing it (rule 43) names the owner rather than becoming a second source.
48. **One decision has one copy.** A change that adds a second copy of a constant, rule, policy or mapping, or edits one of two existing copies without merging them, deletes one or routes it through the other in the same change. A rules model under `tests/model/` compared with the engine is not a second copy (ADR 0012).
49. **A new guard, check or scan lands proven and floored**: it meets rule 6, and it fails when what it inspects is gone, empty or renamed, so it cannot pass by not looking.
50. **No seam, interface or adapter layer until a second adapter exists.**
51. **The table costs nothing at rest, and its speed is measured as it is played.** A frame loop, mapper or canvas that redraws when what it draws has not changed is a defect, and so is a full-screen canvas sized above DPR 1 that does not need the detail. A speed number taken under reduced motion, or only at full CPU speed, measures nothing: measure with motion on and at 4x CPU throttle, before and after, in the PR body (`docs/research/2026-11-03-table-perf/REPORT.md`). A table change puts in its PR body and `DOD-CHECK` before/after captures and frame numbers. Owner's rulings 2026-11-03, -07.
52. **The target never moves with the code.** A change set that touches a target (`TARGETS` in `tools/ci/target-freeze.mjs`) touches nothing under `app/`, `components/` or `lib/`; `Target freeze`, decided by main's copy in a `pull_request_target` workflow, refuses one that does; the ruleset is to require it. A target moves only in a pull request of its own that cites the decision moving it (a `docs/GAME-RULES.md` decision, an ADR, or an owner ruling); the code that meets the new target lands after it, in another (`docs/agents/target-freeze.md`).
53. **A flake is fixed at its source the day it is seen.** No retry, and no test skipped, left todo or filtered out of a run unless it passed elsewhere in that run; CI gate judges it from the runners' own results with the base's `tools/ci/test-verdict.mjs`, which also bounds `tools/ci/quarantine.json`, the only wait for a flake not fixed that day (`docs/agents/suites.md` § A flake is fixed, never retried or quietly skipped).

## How every change is made

The owner's standing instructions, 2026-12-25, for the loop and every other session.

54. **An agent that did not write a code change reviews it before its pull request is ready**: `loop-review` in the loop, `/code-review medium` elsewhere. Fix each confirmed bug, then review the fix. A change to prose alone is read by its author.
55. **A change a player can see also passes `ui-review`** (`.claude/agents/ui-review.md`, the Impeccable critique and audit) before it is pushed, on captures of each changed screen at rest, in motion and interrupted. Its P0 and P1 findings are fixed; the rest go in the PR body.
56. **Plan a large job whole, then split its independent parts across sub-agents that run at once**, each in its own worktree, briefed with goal, files, limits and report length. The main session keeps its context for deciding, reads each result before merging it and never redoes the work. A job of a few calls is done directly.
57. **Spend tokens on the decision, not on finding it**: start from `docs/MAP.md`, search before opening, read ranges, print only failures. Write down what the next session would have to work out again, in the one doc that owns it.
