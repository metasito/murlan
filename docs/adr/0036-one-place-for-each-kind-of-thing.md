# 0036. One place for each kind of thing

**Status:** Accepted
**Date:** 2026-12-30
**Decided by:** the owner, who asked for a repository a person and an agent can both open and find their way in

## Context

`docs/` held App Store pictures, the public site's words and legal texts beside the documents, and its own
documents lay flat. `scripts/` held more than fifty loose files, from the database restore to the font builder. The
root held configs their tools could have found elsewhere.

## Decision

1. **A top-level folder is one kind of thing**, and its `README.md` says what each entry is for. New ones here:
   `store/`, `website/`, `legal/`, `config/`.
2. **`docs/` is only documents**, grouped by who needs them: `product/`, `engineering/`, `operations/`, `agents/`,
   beside `adr/` and `research/`.
3. **`scripts/` is what a person or a build runs; `tools/` is what CI and the agents run.** At the root of
   `scripts/` stay the everyday commands and the files something outside calls by path.
4. **A config is at the root only when its tool looks nowhere else.**
5. **The root `README.md` is the front door**: where to go for each need, every everyday command, the way from a
   change to players, and every folder. `docs/MAP.md` stays the agents' map, loaded in every session.

## Not done

- **No `src/`.** Expo would take it, but hundreds of documents, tests and tools name `lib/`, `components/` or
  `server/` paths, and every open branch would conflict, for one level of folders.
- **`deploy/` and `infra/` stay apart.** Releases read `deploy/` at older commits, so its paths cannot move;
  `infra/` is run by hand on the machine.

## Consequences

- A link from outside to an old path is dead: GitHub does not follow a move.
