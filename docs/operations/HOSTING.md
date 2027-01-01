# Hosting and releases

The production design (ADR-0032). `OPERATIONS.md` says how to set it up; what holds on any host (secrets,
health paths, the container) is `DEPLOY-RUNBOOK.md`.

## Addresses

| What | Where | Run by |
| --- | --- | --- |
| Website | `https://murlanroyale.com` (`www` too) | GitHub Pages, repository `metasito/murlan-royale`, written by `npm run store:site` |
| Game: web, API, live matches, join links; the phone apps' server | `https://game.murlanroyale.com` | the VM below, through the Cloudflare tunnel `murlan` |
| Mail: `support@murlanroyale.com` | the mailbox | Infomaniak (kSuite) |
| Domain registration | `murlanroyale.com` | Infomaniak, organisation "Kenzi Meta" |
| DNS | nameservers `colin` and `virginia.ns.cloudflare.com` | Cloudflare |
| Server | Coolify, on the tailnet only | the VM; today a rehearsal Hetzner machine |
| Images | `ghcr.io/metasito/murlan` | GitHub |

Searches land on `murlanroyale.com`: the game's host answers every page with `X-Robots-Tag: noindex`, and its
`robots.txt` lets crawlers in so that they read it.

Set up so far (2026-12-29): the server, both addresses, the website and the uptime check. Game mail works. The Release button works (first
release 2026-12-30).

## Day to day

| To | Do |
| --- | --- |
| Release the game, web included | approve the night's offer (§ The nightly offer); or GitHub → Actions → **Release** → Run workflow, or `npm run release -- game` (§ Releasing) |
| Change the website or a legal text | edit here, merge, then **Release** → `what` = `website`, or `npm run release -- site` |
| Fix the phone app without the stores | GitHub → Actions → **App update** (`OPERATIONS.md` § Publishing an app update without the stores) |
| See whether the game is up | `https://game.murlanroyale.com/health/ready`; a failed **Uptime** run emails you |
| See errors | `https://game.murlanroyale.com/admin`, then the app's logs in Coolify |
| Something is broken | `OPERATIONS.md` § Incidents |

## Before launch

While `launched` in `deploy/runtime.json` is `false`, what exists is the first version, and nothing is
carried over from it.

- Every version (wire, minimum wire, stored match, instance messages, offline save, settings)
  stays 1. A changed shape needs no bump: `npm run regen` pins it again under 1.
- There is one migration, `migrations/0000_baseline.sql`. After editing `shared/schema.ts`,
  `npm run regen` generates it again; hand-written SQL goes below its `-- custom:` line. A database
  made from an earlier baseline, rehearsal servers included, is dropped and created again.
- `tests/server/launch.test.ts` fails while the switch is off if `deploy/oldest-store-protocol` names a
  store build or `origin/main` is launched.

While it is off, the **Release** run needs `prelaunch` ticked (rehearsals), a `production` EAS build is
refused and `npm run ios:store` warns. A device that already ran the app may stop saving offline matches, because the save version went
back to 1: clear the app's data there once.

From launch, when the owner turns it on (`OPERATIONS.md` § Launching), every rule about bumps, upgrade steps, append-only
records and new migration files applies, here, in `DEPLOY-RUNBOOK.md` and in the code's comments.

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
| App: "Docker Image" application | no published host port, no custom container name, no custom IP (each stops the old container first); health check on, type command, `node /app/scripts/health.mjs` (with it off Coolify stops the old container at once, whatever the image says); stop grace at least `deploy/runtime.json`'s `sigtermGraceMs` |
| Postgres, image per `deploy/runtime.json` | not in Coolify's version list, so set the image field; from 18 the data directory is under `/var/lib/postgresql`: check the volume mounts there and survives a recreate |
| Valkey, per `deploy/runtime.json` | `maxmemory-policy noeviction` and `maxmemory`, both from `keyValue` there (sizing: `DEPLOY-RUNBOOK.md` § Key-value store memory). `coolify-resources.sh` sets them on a store that has none |
| cloudflared | the tunnel's only route is Traefik |

The stores sit on the private Docker network: `*_ALLOW_PLAINTEXT_PRIVATE_NETWORK=1` with
`sslmode=disable`.

**Cloudflare.** Browser Cache TTL "Respect Existing Headers", or `/sw.js` gets cached (ADR-0030).
Two proxies sit in front of the app: `proxyHops` is 2 and Traefik must trust the tunnel's
forwarded headers, or every player shares one rate-limit bucket. Verify with a forged
`X-Forwarded-For` (`OPERATIONS.md`). Name Cloudflare as a processor in `PRIVACY.md`.

## Releasing

Every commit of `main` or a `release/<name>` branch that passes CI is published as
`ghcr.io/metasito/murlan:<commit>` (main's newest also as `:latest`), labelled with its commit, `PROTOCOL_VERSION`,
`MIN_PROTOCOL_VERSION` and `GAME_SCHEMA_VERSION` (`.github/workflows/publish-image.yml`). Nothing deploys.

**The Release button** (GitHub → Actions → **Release** → Run workflow) has four choices in `what`: `game`
(below), `status` (what runs, changes nothing), `monitoring` (`OPERATIONS.md` § Monitoring; needs the
`ALERT_EMAIL` secret in the `production` environment) and `website` (rebuilds `murlanroyale.com` and pushes its
repository; needs `SITE_TOKEN` there). `offer` stays empty. Only people with write access to the repository can
press it. The database, Valkey, the tunnel and the server itself are set up by the scripts in `infra/`, run
on the server (`OPERATIONS.md` § First-time setup).

**To release:** choose `game`, from `main` or a release branch
(§ A release branch). `version` is `latest` or a full commit SHA. The run (`.github/workflows/release.yml`) is `tools/release/release.mjs`, which:

1. **Refuses** on the guards (§ Guards), and runs the live image beside the candidate.
2. Joins Tailscale, sets the app to the image digest, calls Coolify's deploy API and waits.
3. Checks `/health/ready` and the commit in `/metrics` (`murlan_build_info`), then plays a smoke
   match with two throwaway accounts, which it deletes.
4. Tags the image `:live` and names the released commit in the run's summary.

The server applies database migrations when it boots; take no separate step. A run that fails after
the deploy started rolls back to the previous image, unless the database was recreated or
`GAME_SCHEMA_VERSION` changed: then it says so and leaves Coolify on the candidate.

Coolify starts the new container, waits for it to be healthy, then stops the old one, which hands
its tables over through Valkey. **Matches survive; connections still drop once** and reconnect
within about 10 s.

### The nightly offer

Every night `.github/workflows/release-offer.yml` compares `:live` with main's newest image. When something the
image is built from changed, it starts a **Release** run that lists the changes in its summary and waits: GitHub
notifies you, and **Review deployments** → **Approve and deploy** releases it. Nothing happens until then, and
after 30 days GitHub drops it. A newer offer replaces one still waiting; **Reject** drops it until the next night.

- It releases exactly the commit it lists, and refuses if production has since moved past it.
- The run refuses unless GitHub recorded an approval for it, and no offer is made while `production` has no
  required reviewer: the **Release offer** run is then red.
- Two releases never run together: the second refuses, and is started again after the first.
- After a rollback the next offer still contains what was rolled back: reject it until the fix is merged.

### A release branch

`release/<name>`, one level (`release/1.0`), holds a version still while `main` moves on.

1. **Cut it** from a commit of `main` that CI passed, whose own `ci.yml` lists `release/*`:
   `git push origin <sha>:refs/heads/release/1.0`.
2. **Hotfix:** branch off `origin/release/1.0`, open the pull request with `release/1.0` as its base, merge
   on a green `CI gate`.
3. **Release:** once **Publish image** has run for the merge, **Release** → "Use workflow from" →
   `release/1.0`; by hand, `--branch=release/1.0`. `latest` is the branch's newest commit, and the run
   fails while that has no image.
4. **Bring it back at once**, with a merge commit, through a branch of its own (GitHub deletes a merged
   pull request's branch):
   `git switch -c bring-back/1.0 origin/main && git merge origin/release/1.0`, then a pull request to `main`.

`latest` never takes back what is live: a branch without the live commit is refused until it is merged in,
or its own commit is given as `version`. Going back to an older branch is therefore a rollback, with a
rollback's limits. The guards and the launch switch are `main`'s, whichever branch is released.

A hotfix adds no migration and no new wire or stored version: those numbers are `main`'s. Such a change
lands on `main` and is released from there. A branch cut before the launch commit fails CI once `main` is
launched: cut a new one. Store builds are made from `main` only.

### By hand

From a clean checkout of `main`, with Docker running (the side-by-side step), `gh` signed in, and
for `:live` a ghcr.io login that may write packages:

    npm run release -- status --prelaunch     # what runs, and whether the database fits it
    npm run release -- game --prelaunch       # web, API and live matches (`backend` is the same)
    npm run release -- db                     # dump the database on the server
    npm run release -- redis [--restart]
    npm run release -- site                   # the website, pushed to its repository
    npm run release -- all --prelaunch

`--dry-run` changes nothing, `--branch=release/<name>` releases from that branch, `--version=<sha>`
picks a commit, and `--prelaunch` is needed only while `launched` is false. Before launch a new
baseline needs the database recreated: the run refuses, and says which `--drop-accounts=N` accepts it
(it dumps first). Once launched it refuses for good, so recreate before the switch (`OPERATIONS.md` § Launching). `--skip-side-by-side` is for a broken live image or a new baseline.

Settings come from the environment or `~/.murlan-deploy.env`, one `NAME=value` a line:
`COOLIFY_URL`, `COOLIFY_TOKEN`, `PUBLIC_URL` and `MURLAN_SSH` (`user@host` on the tailnet). The app's
own secrets are not among them: change those in Coolify (the application → Environment Variables),
then redeploy.

**To roll back:** the same button, or `--version=<sha>`, with the previous release's commit (in the summary of an earlier Release run), under
the same guards and the exceptions in `DEPLOY-RUNBOOK.md` § Rolling back. After a
`GAME_SCHEMA_VERSION` bump the guard refuses: `OPERATIONS.md` § Roll back by hand. If the broken live
image fails the side-by-side step, tick `skip_side_by_side`.

The web app ships inside the server image, so a release updates it. Native apps do not.

### Settings, once

In the repository: Settings → Environments → `production`. **Required reviewers: add yourself**, and leave
"Prevent self-review" off: the nightly offer and **App update** refuse without it. Every run that uses the
environment then waits for your click, `status` included. The workflow fails, naming the setting, while one is missing.

| Name | Kind | Value |
| --- | --- | --- |
| `TS_OAUTH_CLIENT_ID`, `TS_OAUTH_SECRET` | secret | Tailscale OAuth client with the writable `auth_keys` scope and tag `tag:ci`; the tailnet's ACL lets `tag:ci` reach Coolify |
| `COOLIFY_TOKEN` | secret | Coolify API token with `read`, `write` and `deploy` only, not the setup token (and the API enabled in Coolify) |
| `METRICS_TOKEN` | secret | the app's `METRICS_TOKEN` |
| `COOLIFY_URL` | variable | Coolify at the server's Tailscale IPv4: `http://100.x.y.z:8000` (`monitoring` refuses a name) |
| `ALERT_EMAIL` | secret | where `monitoring` mails its alerts |
| `SITE_TOKEN` | secret | for `website`: a fine-grained GitHub token for `metasito/murlan-royale` alone, with Contents read and write |
| `EXPO_TOKEN` | repository secret, not the environment's | an expo.dev access token, for **App update** and **EAS Build** |
| `PUBLIC_URL` | variable | the game's public `https://` address, no trailing slash |

The GHCR package is public, so the server pulls it without a login. Before the first release, create
the Coolify application with any placeholder image tag; the run sets the real one.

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
| Old and new servers untested together | CI starts the live release's image and the candidate on shared stores, plays, stops the old one | Docker Compose, `tests/soak/blackBox.ts` |
| Schema changes | generated, reviewed SQL files, linted for locks and breaking changes, applied when the server boots | `drizzle-kit generate` / `migrate`, Squawk |
| Unknown build in production | commit and versions as image labels | `docker/metadata-action` |
| Small fixes waiting on store review | over-the-air JavaScript updates; must be in the first store build to work | EAS Update (`expo-updates`) |

## Guards

| Guard | Stops |
| --- | --- |
| Publishing and releasing run the live image beside the candidate on one Postgres and Valkey, play, stop the old one, and require the match to continue (`tools/release/two-version.ts`) | a change between instances, to stored matches or to the schema that breaks the overlap |
| The candidate's `GAME_SCHEMA_VERSION` is the live one or one above (`tools/release/guards.mjs`) | matches discarded at hand-off: a row older than the upgrade chain is **deleted** (`server/game/tableLifecycle.ts`) |
| `MIN_PROTOCOL_VERSION` is at most the oldest supported store build's, kept in `deploy/oldest-store-protocol` (empty: no store build yet) | locking out installed apps |
| An app update speaks the live server's `PROTOCOL_VERSION`, fits a recorded store build and was approved (`tools/release/appUpdate.mjs`) | an update that breaks installed apps |

## Backups and recovery

- A timer on the VM (`infra/install-backups.sh`) takes an encrypted dump of Postgres hourly and
  copies it to S3-compatible storage at **another company**, in the EU, with a key that cannot
  delete. Not Coolify's database backup, which uploads dumps unencrypted: a dump holds every account.
- Coolify's own database is backed up there too. Its `APP_KEY` lives in the owner's password
  manager; without it that backup is useless.
- Valkey is not backed up.
- Replays are secondary (owner, 2026-12-29): if round_replays makes the database or backups heavy,
  prune it sooner or leave it out of the dumps; accounts and results are what must survive.
- A restore deletes again every account deleted since the dump (`BACKEND-HARNESS.md` § Backups).
- Restore is new VM, setup script, Coolify restore, database restore (`OPERATIONS.md`). Rehearse
  before launch and quarterly.

## Watching it

Each watcher covers what the others cannot see:

| Watcher | Runs | Tells you |
| --- | --- | --- |
| External uptime monitor (`OPERATIONS.md` § First-time setup, step 14) | Outside the server | The server, its network or the tunnel is down: everything below but GitHub is then silent |
| `monitoring` service (`OPERATIONS.md` § Monitoring) | On the server | The game is slow or unhealthy, and why |
| Coolify notifications | On the server | A deploy or a Coolify backup failed, or the disk is filling |
| `.github/workflows/uptime.yml` | GitHub | The same as the external monitor, hours late: GitHub rarely starts it on schedule. A second look, not the alarm |
| The app's `/admin` | The game | Server errors, app crashes and player reports, when you open it |

## Build order

1. **Code:** built (stored-match upgrades, migration files, image labels, the two-version test).
2. **Server:** run `OPERATIONS.md` § First-time setup.
3. **Release workflow** and its guards: built, first run against the server on 2026-12-30.
4. **Rehearse:** release under live test matches, pull the power, restore onto an empty machine,
   load test on the real VM. A second throwaway Coolify app with its own stores serves as staging.
5. **Before the first store submission:** separate `MIN_PROTOCOL_VERSION` from
   `PROTOCOL_VERSION`. For Google Play, add the key file `eas.json` names under `submit`.

**Unverified:** Coolify with Postgres 19 and Valkey 9, the real overlap timing, Tailscale from
Actions, and every step of the release workflow against a real Coolify.

## Later, when needed

Continuous WAL archiving → a standby on a second VM → managed Postgres.
