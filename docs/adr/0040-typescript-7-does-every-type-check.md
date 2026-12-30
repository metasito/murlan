# 0040. TypeScript 7 does every type check

**Status:** Accepted
**Date:** 2026-12-30
**Decided by:** the owner: "if possible move to typescript 7 why we have a separate copy?"

## Context

ADR-0017 put `typecheck` on TypeScript 7 and left `typecheck:strict` on 6, because the strict check read its
config through the compiler's API. Two things still hold `typescript` itself at 6: typescript-eslint, whose newest
release (8.79.0, and its canary) accepts `<6.1`, and the classic API (`ts.createSourceFile`, `ts.createProgram`),
which about fifty tests and tools import and which 7.1 does not ship: its `typescript` export is a version number.

## Decision

1. `typecheck:strict` runs on 7 too, and reads its file list from `tsc --showConfig`. This replaces the part of
   ADR-0017 decision 3 that kept it on 6.
2. `typescript` stays at 6 as a library, for the linter and the source scans. Nothing type-checks with it.
3. Dependabot does not propose `typescript` 7, or any major version, nor any package whose version the Expo SDK sets.

## Consequences

- `typescript7` goes, and `typescript` moves, once typescript-eslint accepts 7 and the scans have an API to read
  source with.
