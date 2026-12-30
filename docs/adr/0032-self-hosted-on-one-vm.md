# ADR-0032 — Self-hosted on one VM, released on demand, built for two versions at once

**Status:** Accepted
**Date:** 2026-12-29

## Context

The host was open since ADR-0006. The owner chose self-hosting over managed services, with a
dashboard and our own scripts, Cloudflare in front, and releases that happen only on demand
because they are tied to app-store releases, without downtime. On earlier decisions: "we can
change things for better maintainability now instead of heavy rework later. We are not live yet".

## Decision

1. **One EU VM running Coolify**, with Postgres, Valkey and the app as separate Coolify resources.
2. **Cloudflare Tunnel** is the only way in for players; Tailscale is the only way in for us. No
   web port is open.
3. **Merging builds, a person releases.** CI publishes an image per commit of `main` or a
   `release/<name>` branch (owner, 2026-12-30); production changes only when someone runs the release workflow, which deploys by digest.
4. **A release never ends a match.** The new build reads the previous stored-match version, and
   instance messages stay compatible one release back. This replaces "gate, do not translate" for
   stored matches and ADR-0014 decision 9's "no mixed-deploy compatibility".
5. **Versioned migration files before launch**, run by the release, replacing ADR-0028's boot DDL.
6. **From the first store submission, `MIN_PROTOCOL_VERSION` stays at or below the oldest store
   build still supported.**

Decisions 4 to 6 take effect when built; until then ADR-0014, ADR-0028 and the deploy runbook
describe the code. `docs/operations/HOSTING.md` holds the setup, the release and the build order.

## Consequences

- A machine failure stops every game until a new machine is restored.
- Hourly backups can lose up to an hour of accounts and results. Continuous archiving comes when
  that hour matters.
- We patch, monitor and restore it ourselves.
- A second VM and a permanent staging environment are left out. Each can be added without undoing
  the above.
