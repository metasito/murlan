---
description: Take one ticket from the issue tracker to a merged pull request — pick, claim, build, check, review, merge.
argument-hint: "[issue-number]"
---
Rules are in `docs/agents/RULES.md`, cited here by number. `$ARGUMENTS` is the ticket; empty means pick one.
Asked to work several, or left unattended, finish one before you start the next, and never stop to ask what the
repository can answer.

1. **Pick.** `node tools/agent/tracker.mjs list` prints every open issue. Take a `ready-for-agent` one that is not
   `blocked` and carries no owner's label (`docs/agents/issue-tracker.md` § Labels): `main-red` first, then the
   Launch milestone, then the lowest number.
2. **Read and claim** it (rules 25 and 22). Its `## Definition of done`, as later comments amend it, is what
   the change is judged by. With none that can be checked, or a decision only the owner can make: comment what each
   option costs, swap the labels (rule 28), and take the next ticket.
3. **Branch.** `git fetch origin main && git worktree add -b agent/<n>-<slug> .worktrees/agent-<n> origin/main`, and
   work only there. In a cloud session, whose checkout is yours alone, use the branch the session was given.
4. **Build**, sized by rule 54. A bug starts from a test that fails for the reason you claim (rule 6). The form a
   ticket prescribes is a proposal: when a test rules it out, build what it is for and say why in the commit. Fix a
   root cause for every caller. What you find outside the ticket is rule 34's.
5. **Check and push.** `npm run agent:check` once, and a look at what a player will see (rule 55). Then push
   and open a draft pull request (`tracker.mjs pr-create`) whose body says `Closes #<n>`, what changed, and what you did not check.
6. **Review**, while CI runs, by the `reviewer` agent when rule 54 asks for it. Fix its Blocking findings and every
   CI failure in one push.
7. **Finish.** Read the ticket again (rule 25). Tick the Definition of done in the pull request, each box with the file or test that shows it. Merge
   it (rule 14), if the owner lets this session merge; otherwise say it is ready. Then remove the
   worktree (rule 39) and check that the issue closed. Stopping before that: rule 26.
