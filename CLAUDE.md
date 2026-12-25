# Murlan

Traditional Albanian card game (Big Two family): an Expo app, served as web by an Express +
Socket.io server. A *round* is one deal; a *match* is the rounds played to a target.

This file holds only what reading the code cannot tell you. The map below it says where everything
else is.

@docs/MAP.md

## Where the rest lives

- **When a rule number is cited and you cannot see the rule** — `docs/agents/RULES.md`: every
  rule an agent follows, numbered, the only normative list; cite by number, never restate it.
- **Before claiming, labelling or writing a ticket** — `docs/agents/issue-tracker.md`: the queue
  (GitHub Issues, `metasito/murlan`), labels, claiming, the `gh` invocations.
- **Before any rendering, animation or test change** — `docs/agents/checks.md`: which check
  catches it and what it costs, local ports, the traps that pass every check and still ship
  broken.
- **When a decision needs recording** — `docs/adr/README.md`: the index.
- **Before touching anything under `components/`** — `components/CLAUDE.md`: table and
  UI-component invariants, the design system.
- **Before touching anything under `server/`** — `server/CLAUDE.md`: the production contract,
  boot env, schema, and the server invariants.
- **Before adding, changing or deleting a test** — `tests/CLAUDE.md`: whether it should exist and
  which suite it belongs in.
- **Before naming or arguing about a domain term** — `CONTEXT.md`: the glossary.

## Invariants — each is a bug that shipped

Verify against source before changing any.

- **Every hook runs before `if (!gameState)`** in both game screens, and game state is
  null-checked before `.cards` (`Cannot read property 'cards' of null`).
- **One module chooses a bot's move: `lib/game/autoMove.ts`**, called by the server
  (`server/game/gameTurn.ts`) and the offline table (`context/GameContext.tsx`) both. It once
  landed with only the server calling it, every check green.
- **One module decides when a seat acts: `lib/game/turnSchedule.ts`**: who, after which gates,
  timed or not, and how long a bot thinks. The server's `armTurn`, `context/offlineDriver.ts` and
  the turn chip (`components/turnTimerUi.ts`) only resolve it to their own clocks
  (`tests/tooling/turnScheduleCallers.test.ts`).
- **Before changing a game rule** — it lives in `lib/game/gameEngine.ts`, specified by
  `docs/GAME-RULES.md`; change it only via a decision recorded in `docs/GAME-DECISIONS.md`.
- **No self-defeating safeguards.** A check that exempts what it checks, a ratchet that loosens
  itself, a suspend knob with no floor, a `--yes` baked into a destructive script — each reports
  green by not looking. A safeguard that can be satisfied without the guarded thing being true is
  worse than none.
- **No unit test can see a layout bug**: `@testing-library/react-native` runs on
  `react-test-renderer`, which never runs flexbox. Only `tests/e2e/` (Playwright) catches that
  class — a card fan sat off-screen for months against a green native suite.

## Design

A module offers decisions, not steps: when it offers steps, callers re-derive the decision and
the copies drift (rules 47–50).

## Comments

**Default is no comment, and the default is what almost every line gets.** Four things earn one: an
invisible constraint (an ordering that prevents a race, a platform quirk); a *why* where the obvious
approach is wrong and someone will "fix" it back; a contract the types can't carry; a pointer to the
authority. Name which of the four before you write it; if you cannot, it does not go in.

Never: restating the line below, or the history of a fix (rule 20).

## Working agreement

- **Every change follows rules 54–57** (`docs/agents/RULES.md`): code is reviewed by an agent that did
  not write it, anything a player sees also by `ui-review`, a large job is planned whole and split
  across sub-agents, and tokens go to deciding, not finding.
- **A plugin's skill works inside these rules** (superpowers, ponytail, mattpocock-skills): where they
  disagree the rules win, and a skill never stops unattended work to ask.
- **Design first** for anything touching storage, the socket protocol, or many files.
- **Send independent commands together**: one `Bash` call joined by `&&`, or several tool calls
  in one message. Each turn re-reads the whole conversation; split only where a command needs the
  last one's output.

## Known pitfalls

- `REPLACE navigation action not handled` — the `index` route must exist before navigating.
- **React Compiler can miscompile `useEffect` references.** It comes from `babel-preset-expo`'s own
  dependency; never add a second copy (`tests/ui-rules/reactCompiler.test.ts`).
- **Take only the size from `onLayout`.** It reports a change of size, never of position: on web a
  `ResizeObserver` backs it, so a box whose `top` moves at the same height never fires again and a
  `y` read from it is silently stale.

## LOOP PROTOCOL

`.claude/commands/queue.md` is the only loop protocol, and the only place its procedure is
written down; nothing here restates it (`tests/tooling/rulesAreSingleSourced.test.ts`).

**In a loop process (`$LOOP_TURNS` is set)**, if this session opened with a live run described to
you, read `.claude/commands/queue.md` and resume at the phase it names — do not restart the
ticket, and do not ask whether to continue. Any other session gets one informational line about
the run, which is the loop's, and carries on with what it was asked.

No file is off limits to the loop, and no file count is: what decides whether a change lands is
the review that read it. The invariants here, in `components/CLAUDE.md` and in `server/CLAUDE.md`
all still hold, and a diff reaching one of them is read harder.
