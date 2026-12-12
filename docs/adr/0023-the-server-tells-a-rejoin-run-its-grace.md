# ADR-0023: The server tells a rejoin run its grace, not its deadline

**Status:** Accepted
**Date:** 2026-12-12

## Context

#2228 bounded a rejoin run by `DISCONNECT_GRACE_MS`, counted from the run's first ask. Its own
comment says the client "never learns when the server's grace started", and a server running another
grace (`MURLAN_DISCONNECT_GRACE_MS`) made the bound wrong in both directions (#2264).

## Decision

Every `game:rejoin_failed` carries `graceMs`, the answering process's `disconnectGraceMs()`, as a
duration. The client counts it from the run's start on `performance.now()`. When the field is absent,
it falls back to `DISCONNECT_GRACE_MS` (protocol 28, minimum 27). No remaining time or deadline is
sent: only the owner holds the timer, and the owner never answers "not yet" while holding one. The
refusals that keep a run going come from the socket's own process, often not the owner.

## Consequences

The client holds no grace of its own beyond the fallback. A run still counts from its first ask, so
its bound can be off in either direction.

- When it outlasts the grace, as with a between-rounds seat whose lobby grace is shorter, the cost is
  extra asks. Each one reclaims the seat or gets a verdict.
- When it ends first, as after a hand-off restore re-arms the grace, the sticky notice shows while the
  seat is still held, and pressing it asks again.

A design that sends the real deadline needs the grace in shared state first.
