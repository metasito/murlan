# Operations

Setting the server up, keeping it healthy, and what to do when it is not. The design and the
reasons are `HOSTING.md`; releasing is there too.

**Rehearsed up to step 11** (2026-12-29, Hetzner, Debian 13, Coolify 4.7). The scripts have grown since and
have not rebuilt a new machine from nothing. Steps 12 to 15 have not run:
the backup and restore were checked against a local Postgres and S3 only. The addresses are in
`HOSTING.md` § Addresses.

## First-time setup

### You do: accounts and purchases

Keep every password and key in a password manager.

- [ ] A VM: 4 vCPU, 8 GB, Debian stable, in the EU, **with your SSH public key added when you create it**.
- [ ] A domain, with its DNS on Cloudflare.
- [ ] A Tailscale account, with your own computer joined.
- [ ] An S3-compatible bucket in the EU **at a different company from the VM**: versioning on, a
      lifecycle rule that deletes after 14 days, and an access key that can list, read and write but
      not delete.
- [ ] A dead man's switch (e.g. healthchecks.io) with a 1 hour period, and an uptime monitor.
- [ ] A mail-sending account (`RESEND_API_KEY`, `MAIL_FROM_ADDRESS`).
- [ ] Expo, Apple Developer and Google Play accounts (for the apps).

### You do, then the scripts do

1. [ ] **Provider firewall:** allow inbound TCP 22 and nothing else. Do this before step 3, so
       Coolify's sign-up page is never public. A firewall on the VM is not enough: ports Docker
       publishes bypass it.
2. [ ] Copy the scripts to the VM, from the repository:

       ssh root@<public-ip> mkdir murlan
       scp -r infra deploy scripts root@<public-ip>:murlan/

3. [ ] `ssh root@<public-ip>`, then `bash murlan/infra/setup-vm.sh`. It turns off password logins,
       turns on automatic security updates, and installs Tailscale (follow the sign-in link, or set
       `TS_AUTHKEY`) and Coolify. **Then do the four steps it prints.** Do not close port 22 until
       SSH over Tailscale has worked.
4. [ ] In Coolify (`http://<tailscale-ip>:8000`): enable API access and create a token with
       `read`, `read:sensitive`, `write` and `deploy` (for step 6 only; delete it afterwards)
       ([how](https://coolify.io/docs/api/authorization)). Turn on notifications (e-mail or Telegram)
       for failed deploys, high disk usage and server unreachable.
5. [ ] If the image is private: `docker login ghcr.io` on the VM as root, with a GitHub token that
       has only `read:packages`.
6. [ ] On the VM, with `TAG` a tag the image workflow has published:

       COOLIFY_URL=http://localhost:8000 COOLIFY_TOKEN=... DOMAIN=game.murlanroyale.com \
       IMAGE=ghcr.io/metasito/murlan TAG=... TUNNEL_TOKEN=... RESEND_API_KEY=... MAIL_FROM=... \
       bash murlan/infra/coolify-resources.sh

   `TUNNEL_TOKEN` is from a tunnel you create in Cloudflare (step 9). The script creates everything
   in "What runs in Coolify" except `monitoring`, generates the app's secrets, turns on the Postgres
   hourly dumps and Coolify's failure mails, and makes Traefik believe the tunnel's forwarded
   addresses (without that every player has the tunnel's address and session cookies are not set; it
   is safe only while no port is open to the internet). Safe to run again.
7. [ ] In Coolify, check the Postgres volume is mounted at `/var/lib/postgresql` (Persistent
       Storage), and that data survives a restart of the database.
8. [ ] In Coolify, on the app, add for the store builds `APPLE_TEAM_ID` and `ANDROID_CERT_SHA256`
       (`DEPLOY-RUNBOOK.md` says what each does).
       For web push, on your own computer run `npx web-push generate-vapid-keys` once, save the pair
       in your password manager, add it as `VAPID_PUBLIC_KEY` and `VAPID_PRIVATE_KEY`, and redeploy.
       For Sign in with Apple, in the Apple Developer portal turn the capability on for the app's
       identifier, then under Keys make a key for it, and add its id as `APPLE_KEY_ID` and the
       downloaded file's text as `APPLE_PRIVATE_KEY`. Under Services > Sign in with Apple for Email
       Communication, register the domain of `MAIL_FROM_ADDRESS`, or mail to hidden addresses bounces.
9. [ ] **Tunnel, in Cloudflare** (before step 6, for its token): add a published application route
       `game.murlanroyale.com` → `http://localhost:80`, set Browser Cache TTL to "Respect Existing
       Headers" (ADR-0030) and turn on "Always Use HTTPS".
       `<domain>` below is that host. The bare domain is the website's: GitHub's four `A` and four `AAAA`
       records and `www` → `metasito.github.io`, all "DNS only"
       ([GitHub's addresses](https://docs.github.com/en/pages/configuring-a-custom-domain-for-your-github-pages-site/managing-a-custom-domain-for-your-github-pages-site)).
10. [ ] In Coolify > Settings > General, set "Instance public IPv4" to the Tailscale address, so the
        "Links" menus open.
11. [ ] Deploy the app from Coolify. Then check:
    - `curl https://<domain>/health/ready` shows `db` and `redis` `connected`.
    - `curl -sSI https://<domain>/` answers over HTTP/2.
    - A forged address must not buy a fresh rate limit. This ends in `429`:

          for i in $(seq 1 101); do curl -s -o /dev/null -w '%{http_code}\n' \
            -H 'content-type: application/json' -H "x-forwarded-for: 203.0.113.$((i % 250))" \
            -d "{\"username\":\"nobody$i\",\"password\":\"wrong-password\"}" \
            https://<domain>/api/auth/login; done | tail -1

    - While that limit holds (15 minutes), logging in from another network (a phone on mobile data)
      must still work. If it is refused too, everyone shares one bucket: recheck the proxy line `coolify-resources.sh` adds.
    Then set up "Monitoring" below: it needs the app running. And run `bash murlan/infra/install-maintenance.sh`
    ("Maintenance that runs itself" below) once Coolify has made its first hourly dump.
12. [ ] **Backups.** On the VM: `bash murlan/infra/install-backups.sh`, fill in
        `/etc/murlan/backup.env` as it says, run it again. Put `BACKUP_ENCRYPTION_KEY` in your
        password manager. Then `touch /etc/murlan/tombstones.jsonl && murlan-db restore`, which must
        end "Restored and verified". From then on the weekly restore test covers these dumps too.
13. [ ] **Coolify's own backup.** Coolify > Settings > Backup: add the bucket as S3 storage and turn
        it on. Save `APP_KEY` from `/data/coolify/source/.env` in your password manager: the backup
        is useless without it ([Coolify's guide](https://coolify.io/docs/core/backup-and-recovery/instance-backup)).
14. [ ] **The uptime monitor**, at a service outside the VM ([UptimeRobot](https://uptimerobot.com/) or
        similar). The page answers 200 with the database down, so the monitor must read its text:
        - Type: keyword (not HTTP or ping). URL: `https://<domain>/health/ready`. Every 5 minutes or less.
        - Keyword, quotes included: `"db":"connected","redis":"connected"`.
        - Alert when the keyword is **missing**, to an address you read.
        - Test it: change the keyword to `test-alarm`, wait for the alert, change it back.
        - Save the login in your password manager, and write the service's name in the release
          checklist (#44): nothing in this repository can tell whether the monitor exists.
15. [ ] GitHub: add the settings in `HOSTING.md` § Settings, once. Its `COOLIFY_TOKEN` is a second token,
        without `read:sensitive`.
16. [ ] Before the first store submission: name Cloudflare and Expo in `PRIVACY.md`, and fill the
        `submit` placeholders in `eas.json`.

## Launching

Once, when the owner turns the launch switch on: before the first real player or the first store
submission. The database comes first, because the release tool never recreates one after the switch, and an
image cannot boot on a database made from another baseline.

1. From a clean, current `main`:

       npm run release -- status --prelaunch     # says whether the database fits, and the accounts in it
       npm run release -- game --prelaunch --drop-accounts=N --skip-side-by-side
       npm run release -- site

   The second line dumps the database, then recreates it. When `status` says the database fits, leave
   its last two flags out: nothing needs recreating.
2. In `deploy/runtime.json` set `"launched": true`, alone in its commit, and merge it. There is no way
   back (`HOSTING.md` § Before launch). Wait for CI and **Publish image**, then
   `npm run release -- game`, without flags.
3. Then the store build (`store/README.md`, step 11).

## What runs in Coolify

One project, `murlan`, environment `production`:

| Resource | What it is | Created by |
| --- | --- | --- |
| `murlan` | The game: web, API, live matches | `coolify-resources.sh` |
| `murlan-postgres` | The record; hourly dumps on the server | `coolify-resources.sh` |
| `murlan-valkey` | Live matches; `noeviction`, memory limit, no backup | `coolify-resources.sh` |
| `cloudflared` | The tunnel, the only way in from the internet | `coolify-resources.sh` |
| `monitoring` | Prometheus, Alertmanager, Grafana, blackbox probes | `monitoring/coolify-monitoring.mjs` |

No script can set these: the Coolify admin account and API token, the instance IPv4 (step 10), the
Cloudflare route (step 9), and the canvas, which is a drawing only. The canvas draws `cloudflared` →
`murlan` → `murlan-postgres` and `murlan-valkey`, and `monitoring` → `murlan`.

## Monitoring

`monitoring` holds Prometheus with `deploy/alerts.yml` and probes of `/health/ready` and the website,
node-exporter (the server's disk, memory and processor) and Grafana, whose home dashboard has the quick links. All on the
tailnet only:

| Open | At |
| --- | --- |
| Grafana: graphs and links. User `admin`, password in Coolify, `monitoring` > Environment Variables, `SERVICE_PASSWORD_GRAFANA` | `http://<tailscale-ip>:3000` |
| Prometheus: what is firing, and why | `http://<tailscale-ip>:9090/alerts` |
| Alertmanager: silence an alert | `http://<tailscale-ip>:9093` |

Grafana's dashboards, one per topic (`infra/monitoring/dashboards.mjs`), linked from the bar at the top:

| Dashboard | For |
| --- | --- |
| Overview | Is it up, what is firing, latest server errors, quick links |
| Players | Accounts, activity, ladder, rooms |
| Errors and reports | Server errors, app crashes, bug and player reports, suspensions |
| Game server | Move speed, disconnects, rejoins, bots, anything dropped |
| Machine and data | Disk, memory, processor, database, Valkey, certificate |

The database panels read Postgres as `grafana_ro` (`infra/monitoring/grafana-role.sql`), which cannot read a
password, token, e-mail address column or hand of cards (text players type can still quote anything). Grafana changes nothing: suspend, restore and rename stay on
`https://<domain>/admin`.

It runs on the machine it watches, so it cannot report that machine dying: the external uptime monitor does.

**On the server** (once, and again after `METRICS_TOKEN` or `RESEND_API_KEY` changes or the database is
recreated): write the secret files and Grafana's database login.

```bash
bash murlan/infra/monitoring/secrets.sh
```

**To change it** after merging a change to `deploy/alerts.yml` or `infra/monitoring/`: GitHub → Actions →
**Release** → `what` = `monitoring`. **To install it** (or without GitHub), from your computer, with
`COOLIFY_URL` (the Tailscale address), `COOLIFY_TOKEN` and `ALERT_EMAIL` in `~/.murlan-deploy.env`:

    node infra/monitoring/coolify-monitoring.mjs

Without the secret files no mail leaves and nothing says so. Test after any change; a mail arrives within
a minute:

    docker exec $(docker ps -qf name=alertmanager) amtool alert add Test severity=ticket --alertmanager.url=http://localhost:9093

Grafana reads the admin password only on its first start: changing the variable later does nothing.
It loads only the Prometheus and Postgres data sources; to add another, remove it from `GF_PLUGINS_DISABLE_PLUGINS`
in the script.

## Routine maintenance

**Daily:** nothing, unless something alerts you (uptime, dead man's switch, Coolify).

### Maintenance that runs itself

Installed once, and again after a change to either script. From your computer, in an up-to-date checkout, then on the server:

    scp -r infra root@<tailscale-ip>:murlan/
    ssh root@<tailscale-ip> bash murlan/infra/install-maintenance.sh

It ends with a first restore test, which must print `ok:`. Then release `monitoring` (above), which brings the alert.

| When (the server's clock, UTC) | What | If it goes wrong |
| --- | --- | --- |
| Hourly | `murlan-update-check`: looks for a pending reboot or security updates. It changes nothing, and **nothing reboots by itself** | You get mail: `MurlanRebootNeeded`, `MurlanSecurityUpdatesWaiting` (2 days), or `MurlanUpdateCheckStopped` |
| Sunday 01:20 | `murlan-restore-test`: restores the newest dump into a throwaway Postgres, counts the accounts, deletes it. It never connects to the live database | `MurlanRestoreTestFailing` mails you when it failed, stopped or was never installed. Read `journalctl -u murlan-restore-test` |

The restore test reads Coolify's hourly dump **on this server**, and the off-server one too once step 12 is
done. Until then it prints `NOT TESTED`: a pass does not mean the data survives losing the machine, which
`MurlanBackupAgeUnknown` keeps saying. Docker, Tailscale and Coolify are never upgraded by either.

### By hand

**When a reboot is mailed:** pick a quiet hour and run `reboot`. Every connection drops for about a minute.

**Monthly, at a quiet hour** (a reboot drops every connection for about a minute):

- [ ] `apt update && apt full-upgrade`, then `reboot`. Security fixes install themselves; this picks
      up Docker and Tailscale.
- [ ] Update Coolify from its dashboard, and its proxy if it says it is outdated.
- [ ] Glance at disk usage, and that the newest dump in the bucket is under an hour old.

**Quarterly, restore drill:**

- [ ] `murlan-db restore` (writes only to `murlan_restore_verify`). Note the time it took.
- [ ] Check the password manager still holds `BACKUP_ENCRYPTION_KEY` and `APP_KEY`.

**Yearly:** rebuild on a second, throwaway VM from nothing: this checklist, then "The server is gone".

After a Postgres major change in `deploy/runtime.json`, run `install-backups.sh` again from an
up-to-date checkout.

## Publishing an app update without the stores

`expo-updates` sends JavaScript and asset changes to installed store builds. Native changes (a new
native module, an SDK upgrade, most `app.json` changes) need a store release: the `fingerprint`
runtime version makes sure an update only reaches builds it fits.
A build too old for the server shows "Update required": its button loads the update published for
that build, or opens the store page when there is none (`lib/device/getUpdate.ts`).

**To publish:** release the server first, then GitHub → Actions → **App update** → Run workflow, from `main` or a
release branch whose `CI gate` is green. The run (`.github/workflows/app-update.yml`):

1. **Checks** (`tools/release/appUpdate.mjs`): `CI gate`, the same `PROTOCOL_VERSION` as the live server, and a
   fingerprint that a recorded store build has. What it cannot read, it refuses.
2. Publishes to the `preview` channel, with the settings of `eas.json`'s `production` profile.
3. Waits for your approval. **Try it first** on a phone with a `preview` build of the same native code (EAS Build →
   `preview`; a TestFlight build listens to `production` only), then approve; reject it otherwise, since the next
   run waits for this one.
4. Checks again, against the commit the live server reports, and gives production the very update preview got.

The protocol does not cover the HTTP routes: an update that calls a new one needs the server that has it live.

**Recorded builds.** EAS knows its own. `npm run ios:store` builds have no EAS build ID, so after the upload it
pushes the fingerprint Xcode built into the app as the tag `store-ios-<fingerprint>`; the Mac needs `git push`
access. A build uploaded before this existed has no tag and gets no update: upload a new one, or, if its archive is
still there, `node tools/release/appUpdate.mjs record <the .app inside the archive> <its commit>`. To stop updates to
a build, delete its tag.

Players get it on the second launch: the first downloads it. To undo, run `npx eas-cli@latest login` once, then
`npx eas-cli@latest update:rollback`. The web app is not affected; it ships with the server.

## App crashes

Grafana, "Errors and reports", lists them. An iPhone or Android stack holds addresses, not lines; its version
names the bundle that ran, as `1.0.0 (3f2a91bc)`. On the computer that kept that bundle's source map:

    npm run crash -- read 3f2a91bc      # paste the stack, Enter, Ctrl-D

Maps are kept in `~/.murlan-sourcemaps` there, and nowhere public: back that folder up, as a lost map cannot be made again.

| Built by | Its map is kept by |
| --- | --- |
| `npm run ios:store` | Itself |
| EAS (**EAS Build** workflow, Android) | You, once the build is done: `npm run crash -- keep <build id>`, signed in to `eas-cli`. EAS deletes old builds' files |
| `eas update` run by hand | You, straight after: `npm run crash -- keep dist` |
| The **App update** workflow | Nobody yet: its crashes cannot be read |

Builds from before this was added name no bundle, and cannot be read. Web crashes need none of this: `/admin` shows their line.

## Incidents

First look: the uptime monitor, then Coolify's logs for the resource, `df -h`, and the app's `/admin`.

| What happened | Do |
| --- | --- |
| A release broke it | Release the previous release's commit SHA (`HOSTING.md` § Releasing); refused after a schema bump: "Roll back by hand" below |
| The live image blocks the rollback's side-by-side test | Run Release with `skip_side_by_side` ticked |
| App down, nothing released | Restart it in Coolify; read its logs |
| Database or Valkey down | Restart that resource; check disk space first |
| Site unreachable, app healthy | Restart cloudflared; check the tunnel in Cloudflare |
| Disk full | `docker image prune -a`, then raise Coolify's cleanup frequency |
| Locked out over Tailscale | The provider's web console |
| A secret leaked | Replace it (`server/http/bootEnv.ts` describes `_PREVIOUS`), redeploy |
| Data deleted or corrupted | "Restore the database" below |
| The server is gone | "The server is gone" below |

### Database roles: not on this host yet

Do not point `DATABASE_URL` at the least-privilege roles (`DEPLOY-RUNBOOK.md` § Database roles):
migrations run when the app boots, and the release has no `db:migrate` step, so a release with a
migration would fail to start. If you ever apply `deploy/db-roles.sql`, run it again after every
restore: the restored database is a new one and has none of its ownership or grants.

### Restore the database

Stop the app in Coolify, then on the VM:

```bash
murlan-db list                    # the dumps, oldest first
murlan-db restore                 # newest dump; or: murlan-db restore murlan-YYYYMMDD-HHMMSS.dump.enc
murlan-db restore --promote       # same, then swaps it in; the old database is kept, renamed
```

After `--promote`, run `secrets.sh` again ("Monitoring" above): Grafana's grants are not in a dump.

`--promote` refuses a dump with no users unless you add `--force`. If the newest dump is damaged, name an
older one and add `--skip-newest`.

Then start the app. Accounts deleted after the dump are deleted again, read from the live database
if it still answers and from the newest dump. If it does not answer the run warns you: a deletion
newer than the newest dump is then known only from `/etc/murlan/tombstones.jsonl`, one
`{"userId":"<uuid>","deletedAt":"<ISO time>"}` per line, which you fill by hand.

### The server is gone

1. New VM, firewall, `setup-vm.sh` (steps 1–3 above).
2. Restore Coolify from its backup with the saved `APP_KEY`
   ([guide](https://coolify.io/docs/core/backup-and-recovery/instance-restore)), then start Postgres,
   Valkey, cloudflared and the proxy from it. Without that backup, do steps 4–10 again.
3. `bash murlan/infra/install-backups.sh --no-start`, with the same `BACKUP_ENCRYPTION_KEY`. Without
   the flag it backs up the empty new database, which then is the newest dump.
4. `murlan-db list`, pick the last dump taken **before** the old server died, and
   `murlan-db restore <that-name> --promote` ("Restore the database" above).
5. Deploy the app, then `bash murlan/infra/install-backups.sh` to start the backups. The tunnel
   reconnects with the same token.
6. "Monitoring" above: `secrets.sh`, then the script.

### Roll back by hand

The Release workflow refuses to go down a `GAME_SCHEMA_VERSION`. Matches the newer build saved are
unreadable by the older one: they stay stored but frozen (`DEPLOY-RUNBOOK.md` § Rolling back says how
to drain first, and how to count them). Prefer fixing forward. If you must:

1. On the VM, the older image's digest:

       docker buildx imagetools inspect ghcr.io/metasito/murlan:<commit> --format '{{json .Manifest}}' | jq -r .digest

2. In Coolify, on the app, set the image tag to `sha256-<hex>` (the digest with `-` for `:`; a
   commit tag would make the next Release run refuse), then Deploy.
