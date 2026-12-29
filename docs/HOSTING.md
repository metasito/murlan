# Hosting and releases

The production design (ADR-0032). **Nothing here is running yet**: § Build order says what is left,
`OPERATIONS.md` how to set it up. What holds on any host (secrets, health paths, the container) is `DEPLOY-RUNBOOK.md`.

## The machine

One VM in the EU: 4 vCPU, 8 GB, 80 GB or more. Candidates, excluding VAT, as read on 2026-12-29:
Hetzner CX33 at €8.99 (marked unavailable; check the console), else netcup VPS 1000 G12.5 at about
€14. Debian stable with automatic security updates. SSH by key.

```
players → Cloudflare → Tunnel → Traefik (Coolify's) → app → Postgres, Valkey
us      → Tailscale  → Coolify dashboard, SSH
```

The provider's firewall closes every inbound port. Do not rely on a host firewall: ports Docker
publishes bypass it.

| Resource in Coolify | Settings that matter |
| --- | --- |
| App: "Docker Image" application | no published host port, no custom container name, no custom IP (each stops the old container first); dashboard health check off, so the image's own is used; stop grace at least `deploy/runtime.json`'s `sigtermGraceMs` |
| Postgres, image per `deploy/runtime.json` | not in Coolify's version list, so set the image field; from 18 the data directory is under `/var/lib/postgresql`: check the volume mounts there and survives a recreate |
| Valkey, per `deploy/runtime.json` | `maxmemory-policy noeviction` |
| cloudflared | the tunnel's only route is Traefik |

The stores sit on the private Docker network: `*_ALLOW_PLAINTEXT_PRIVATE_NETWORK=1` with
`sslmode=disable`.

**Cloudflare.** Browser Cache TTL "Respect Existing Headers", or `/sw.js` gets cached (ADR-0030).
Two proxies sit in front of the app: `proxyHops` is 2 and Traefik must trust the tunnel's
forwarded headers, or every player shares one rate-limit bucket. Verify with a forged
`X-Forwarded-For` (`OPERATIONS.md`). Name Cloudflare as a processor in `PRIVACY.md`.

## Releasing

Merging to `main` publishes an image labelled with its commit, `PROTOCOL_VERSION`,
`MIN_PROTOCOL_VERSION` and `GAME_SCHEMA_VERSION`. Nothing deploys.

A manual GitHub workflow takes the image to release, and in order:

1. **Refuses** if the image cannot run beside the live one (§ Guards).
2. Backs up, then applies migrations.
3. Joins Tailscale, sets the app to the image digest, calls Coolify's deploy API.
4. Waits for the result, checks `/health/ready` and the version served, and plays a smoke match.

Coolify starts the new container, waits for it to be healthy, then stops the old one, which hands
its tables over through Valkey. **Matches survive; connections still drop once** and reconnect
within about 10 s.

**Rolling back** is the same workflow with the previous digest, under the same guards and the
exceptions in `DEPLOY-RUNBOOK.md` § Rolling back.

The web app ships inside the server image, so a release updates it. Native apps do not.

## Releasing with the app stores

1. Release the server first. It must still serve every store build in use.
2. Build and submit with EAS; roll out in phases.
3. Raise `MIN_PROTOCOL_VERSION` in a later release, only once the old build is gone. Those players
   see the update prompt.

Schema and wire changes are expand, then migrate, then contract, in separate releases
(`DEPLOY-RUNBOOK.md` § Changing schema or protocol once players exist).

## How each problem is solved

| Problem | Solution | Tool |
| --- | --- | --- |
| A new stored-match version deletes live matches | one upgrade function from the previous version, run before the parse; a saved old row as its fixture. Releases that change it go one version at a time | zod (`shared/persistedEnvelope.ts`), `tests/server/storedShapeVersions.test.ts` |
| Old apps locked out | `MIN_PROTOCOL_VERSION` moves only on purpose; changes are additive | zod's loose readers, the guard in § Guards |
| Old and new servers untested together | CI starts the live release's image and the candidate on shared stores, plays, stops the old one | GitHub Actions service containers, `tests/soak/blackBox.ts` |
| Schema changes | generated, reviewed SQL files, linted for locks and breaking changes, applied by the release | `drizzle-kit generate` / `migrate`, Squawk |
| Unknown build in production | commit and versions as image labels | `docker/metadata-action` |
| Small fixes waiting on store review | over-the-air JavaScript updates; must be in the first store build to work | EAS Update (`expo-updates`) |

## Guards

| Guard | Stops |
| --- | --- |
| CI runs the previous release's image beside the candidate on one Postgres and Valkey, plays, stops the old one, and requires the match to continue | a change between instances, to stored matches or to the schema that breaks the overlap |
| The candidate reads the live `GAME_SCHEMA_VERSION` | matches discarded at hand-off: today an older row is **deleted** (`server/game/tableLifecycle.ts`) |
| `MIN_PROTOCOL_VERSION` is at most the oldest supported store build's, kept in a committed file | locking out installed apps |

## Backups and recovery

- A timer on the VM (`infra/install-backups.sh`) takes an encrypted dump of Postgres hourly and
  copies it to S3-compatible storage at **another company**, in the EU, with a key that cannot
  delete. Not Coolify's database backup, which uploads dumps unencrypted: a dump holds every account.
- Coolify's own database is backed up there too. Its `APP_KEY` lives in the owner's password
  manager; without it that backup is useless.
- Valkey is not backed up.
- After a restore, re-run account deletions made since the dump.
- Restore is new VM, setup script, Coolify restore, database restore (`OPERATIONS.md`). Rehearse
  before launch and quarterly.

## Watching it

An uptime check from outside on `/health/ready`, reading `db` and `redis` in the body. Coolify
notifications for disk, failed backups and failed deploys. The app's `/admin` for errors. No
metrics server until something needs it.

## Build order

1. **Code, before any server:** read the previous stored-match version; migration files; image
   labels and a real commit in `/api/admin/version`; the two-version CI test.
2. **Server:** run `OPERATIONS.md` § First-time setup.
3. **Release workflow** and its guards.
4. **Rehearse:** release under live test matches, pull the power, restore onto an empty machine,
   load test on the real VM. A second throwaway Coolify app with its own stores serves as staging.
5. **Before the first store submission:** separate `MIN_PROTOCOL_VERSION` from
   `PROTOCOL_VERSION`; fill the `submit` placeholders in `eas.json`.

**Unverified:** Coolify with Postgres 19 and Valkey 9, the real overlap timing, Tailscale from
Actions.

## Later, when needed

Continuous WAL archiving → a standby on a second VM → managed Postgres.
