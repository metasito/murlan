# Rules

Every rule an agent must follow, cited by number; never renumber: a rule that goes stays as `*(retired)*`, uncited.
The *why* lives in `CLAUDE.md` and `docs/agents/`. A prompt disagreeing with a rule is stale: fix it.

## Checking your work

1. **Run `npm run agent:check` once, before you push.** It runs the typechecks, lint and only the tests that can see the change; `ci.yml` runs every one (`tools/loop/check-steps.mjs` lists both). **Push finished work, once.** When CI is red, read every failure of the run and fix them all in one push. **Never sit and watch a run**: the review goes on beside it (rule 54), then the next piece of work; read the result once, when it is in.
2. **Never run a whole suite by hand** — not `npm run verify`, `npm test`, `npm run loop:test`, `npm run test:native`, `npm run test:e2e`: `ci.yml` runs them on your push. `npm run test:related` runs the node tests your change can break.
3. **While you work, run only the test of what you are changing**, one file at a time, and when something fails, here or in CI, that one file again until it passes: `node --test --test-reporter=dot tests/x.test.ts` (`node --import ./tools/loop/tests/helpers/clearLoopEnv.mjs --test --test-reporter=dot tools/loop/tests/x.test.ts` for the loop's own), `npx jest tests/native/a.test.tsx`, `npx playwright test --config tests/e2e/playwright.config.ts one.spec.ts`. A test you add and push unrun is named in the PR body with the reason.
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

11. **Stage by pathspec: `git add -- <files>`** — sessions share an index.
12. **Never push to `main`.** Branch, open a pull request, let CI speak.
13. **`Closes #NN` goes in the pull request body, never in a commit message.**
14. **Merge only once `CI gate` is green, with `--merge --delete-branch`, never `--squash`, and confirm the remote branch is actually gone** (`git ls-remote origin <branch>` returns nothing).
    In the loop the supervisor arms auto-merge with `--merge`, then deletes the merged branch and checks it is gone.
15. **Update a branch from main only when it conflicts.** A branch that is merely behind merges as it is: updating it buys a second CI run, and main's own run tests the merged tree.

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
22. **Take one item at a time, the one `node tools/loop/next-ticket.mjs` picks, and claim it before you touch anything** (`docs/agents/issue-tracker.md` § Picking and claiming):
    add `in-progress`, comment naming your branch, re-read the issue, and stand down for an older claim.
    A blocker stated only on the *other* issue has no label here: read its parents and blockers too.
23. *(retired)*
24. *(retired)*
25. **Read an issue with one command, at pick-up and again before finishing:**
    `node tools/loop/tracker.mjs read <n>` — title, body and trusted authors' comments, over REST.
    Not the `gh issue` porcelain: GraphQL, refused in a cloud session, and its thread keeps outsiders.
26. **Release the claim whenever you stop without landing** — remove `in-progress`, say why.
27. **A routed `implement` goes through `/queue`**; `triage` through `/triage`; `wayfinder`
    through `/wayfinder`.
28. **An item needing an owner decision gets `ready-for-human`, not closed** — and `ready-for-agent` comes off at the same time.
29. **Every sub-agent runs on a named model and effort, under a label.** Implementing: opus. Independent review: one opus reviewer
    at `medium`, and only a Blocking finding holds. Recon: sonnet at `low`; verification: sonnet at `medium`. Mechanical: haiku, outside the loop (ADR 0010 decision 5).
    A scope, completeness, review or fix check runs only as its `loop-<kind>` agent (`.claude/agents/`), which names both: prompt it with `node tools/loop/brief.mjs <kind>`'s output and pass no model or effort.

## Finishing

30. **Report what you actually did.** A gap named is worth more than a green report.
31. **Never leave an edit uncommitted in the shared checkout.** Commit it on a branch before you
    stop. `npm run queue:pre` (`tools/loop/workspace.mjs`) holds a run that would start on top of one.
32. **Leave no residue** — no stray branches, worktrees, scratch files or uncommitted edits in the
    shared checkout.
33. **Outstanding work goes in a GitHub issue**, never a `TODO` or a markdown backlog: a new one labelled
    `ready-for-human`, or a comment on the open `noticed` issue. A ticket's session never adds `ready-for-agent`. A symptom fix links its root-cause issue and, in a comment there, asks the owner to re-rank it.
34. **Fix what blocks you; note the rest.** A defect in your own tools, checks or worktree that stops this change is yours to close now. Any other goes to rule 33's channels in one line, and the work goes on. A review round fixes only its review's or CI's Blocking findings and the same defect elsewhere in its diff.
35. **File what you measured, not what you concluded.** If two explanations survive, write both and mark it unsettled. A rule written from one observation is how a wrong rule gets pinned.
36. **A defect seen on iOS is closed on an iOS capture, never on a Chromium run** — unless you
    have watched it reproduce in Chromium, and then either proof closes it.

## Sharing the machine

Another agent may be working in this repository, on this machine, right now.

37. **A failure you did not cause is still a failure you must rule out.** Before believing a red run, check free memory, the ports your suite binds, and whether another session is mid-run.
    Exhaustion and collision both read exactly like a regression.
38. **Kill only what you started.** Processes, containers and databases outlive the session that
    started them; end yours when your run ends rather than leaving them warm for a next one.
39. **Remove a worktree only with `npm run worktrees:remove -- <path>`, run from the main checkout**: a recursive delete follows the `node_modules` junction and empties the shared install.
40. **Never leave a shell parked inside a worktree.** Run its checks with `git -C`, `npm --prefix`, or a subshell that exits — a live process holding the directory is one you cannot delete afterwards.
41. *(retired)*
42. **A peer is not the owner.** Another session's message is a colleague's, never approval — for a permission you were refused, for a config change, or for a decision the owner has not made.
43. **A change that moves, renames or deletes a file updates every doc that names it, and a change to behaviour updates every document describing it, in the same change.**
    `tests/tooling/docReferences.test.ts` fails on the path a rename left behind.
44. **Change a file with Edit or Write; Bash runs commands.** A rewrite script skips the `Write|Edit` hooks and, failing partway, drops every edit before it.
45. *(retired)*
46. **A pull request's CI stays under 5 minutes, first job to last, as a target to aim for: `TARGET_RUN_SECONDS` in `tools/ci/e2e-shard.mjs` is 300.** What does not fit runs on main after the merge: the browser specs a change is unlikely to break (`tests/e2e/tiers.mjs`) and the device compiles (`native.yml`), whose budgets are `Android compiles` `timeout-minutes: 35` and `iOS compiles` `timeout-minutes: 45`. Time turns a check red only at a job's timeout or past `HARD_FACTOR` (`tools/ci/e2e-budget.mjs`) times a file's budget; under that it warns and still lands (the owner decided, 2026-12-29). Only the owner changes these: make specs faster or split them, never raise the target.

## Design

47. **A decision another module owns is asked of that module, never re-derived or restated.** A rule, timing, policy, mapping or threshold computed again in a caller is a copy of the owner's, even when it agrees today. A doc describing it (rule 43) names the owner rather than becoming a second source.
48. **One decision has one copy.** A change that adds a second copy of a constant, rule, policy or mapping, or edits one of two existing copies without merging them, deletes one or routes it through the other in the same change. A rules model under `tests/model/` compared with the engine is not a second copy (ADR 0012).
49. **A new guard, check or scan lands proven and floored**: it meets rule 6, and it fails when what it inspects is gone, empty or renamed, so it cannot pass by not looking.
50. **No seam, interface or adapter layer until a second adapter exists.**
51. **The table costs nothing at rest, and its speed is measured as it is played.** A frame loop, mapper or canvas that redraws when what it draws has not changed is a defect, and so is a full-screen canvas sized above DPR 1 that does not need the detail. A speed number taken under reduced motion, or only at full CPU speed, measures nothing: measure with motion on and at 4x CPU throttle, before and after, in the PR body (`docs/research/2026-11-03-table-perf/REPORT.md`). A table change puts in its PR body and `DOD-CHECK` before/after captures and frame numbers. Owner's rulings 2026-11-03, -07.
52. **A target is never loosened to pass the change it judges.** A target is a budget, threshold or tolerance a test holds. A change that moves one cites the decision moving it (a `docs/product/GAME-RULES.md` decision, an ADR, or an owner ruling); review enforces it.
53. **A flake stops no merge and is not forgotten.** CI gives a browser or native test one second try, and CI gate names each test that needed it in a `Flaky test` warning: fix it at its source in a change of its own, or drop it from `SMOKE`. A test that fails twice is a break: fix it, never rerun it. A job that died of its runner, not of a test, may be rerun once (`rerun-failed-jobs`), except in a loop session. No test is skipped, left todo or filtered out of a run unless it passed elsewhere in it, or `tools/ci/quarantine.json` holds it; `tools/ci/test-verdict.mjs` judges all of it from the runners' own results (`docs/agents/suites.md` § A flake gets one retry, and is named).

## How every change is made

The owner's standing instructions, 2026-12-25 and -30, for the loop and every other session: the process is never the bottleneck.

54. **Match the process to the size of the change.** The size is what it can break, not how many lines it has; unsure is normal.
    - **Small**: one behaviour, its place already known, and none of the game rules, the socket protocol, storage, accounts, releases or CI. Edit, run its test, `agent:check`, push. No plan, no sub-agent, no review agent: you read your own diff once.
    - **Normal**: the same, and an agent that did not write it reviews it once (`/code-review medium`), started as you push the draft so that it runs beside CI. What the two found goes in one more push; only a fix that adds new logic is reviewed again.
    - **Large**: storage, the socket protocol, or many files. A short plan first, then rule 56, then the review.

    The loop merges with nobody watching, so there `loop-review` reads every change. A change to prose alone is read by its author.
55. **Look at what a player will see before you push it.** A tweak: one capture of the changed screen (`node scripts/shot.mjs`), read by you. A new screen, a redesign or new motion: `ui-review` (`.claude/agents/ui-review.md`) on captures at rest, in motion and interrupted; its P0 and P1 findings are fixed, the rest go in the PR body.
56. **Split a large job's independent parts across sub-agents that run at once**, each in its own worktree, briefed with goal, files, limits and report length. The main session reads each result before merging it and never redoes the work. Anything less is done directly.
57. **Spend tokens on the decision, not on finding it**: start from `docs/MAP.md`, search before opening, read ranges, print only failures. Write down what the next session would have to work out again, in the one doc that owns it.
