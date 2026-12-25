# Murlan

A digital version of Murlan, a traditional Albanian shedding-type card game. The UI is
English, Italian and Albanian; English (`locales/en.ts`) is the source of truth and the
other two are translations of it. The game itself is Albanian in origin. The stack is
`package.json`'s dependency list.

- **Before working in this repo** — `CLAUDE.md`: the conventions an agent keeps here.
- **Before asking how the system is built** — `docs/ARCHITECTURE.md`: layers, data flow,
  socket lifecycle, persistence.
- **Before changing or arguing about a game rule** — `docs/GAME-RULES.md`: the specification
  the engine implements.

## Running it locally

```sh
npm run setup        # once per clone, and after a pull that changes tools; safe to run again
npm run server:dev   # Express + Socket.io (Node's type stripping, no build step)
EXPO_PUBLIC_DOMAIN=<host:port> npm run expo:dev   # Expo dev server, over a tunnel
```

`setup` installs the packages, the test browser, the Claude Code skills `skills-lock.json` pins and the
plugins `.claude/settings.json` turns on, skips those you already have, then says what the machine still
lacks. The rules and review agents come with the clone. A Claude Code session names anything missing
when it starts. Node is `.node-version`'s; browser
and server tests need Docker; art (`npm run art -- link`) needs [uv](https://docs.astral.sh/uv/), which
fetches Blender itself.

Needs `DATABASE_URL`, `REDIS_URL` and `SESSION_SECRET` in the environment — the server fails fast on boot
without them. `server/CLAUDE.md`'s Production section has the full env contract (what's needed
only in production, `PORT`'s default).

**On the web, Metro's dev server (`:8081`) draws the fallback felt, never the Skia one.** CanvasKit's
wasm is served by Express alone (`server/http/canvasKit.ts`, at `CANVASKIT_URL` in
`lib/canvaskit.ts`), and Metro has no such route, so the load fails and the table quietly falls
back. A table mounting retries a failed load once (`canvasKitLoadsAtMount`,
`components/table/feltSkiaBoundary.tsx`); after that the page keeps the fallback until it is
reloaded. To see the Skia felt in a browser, open the table through Express: `npm run play`
(a production export on port 5000) or the e2e build. The server side does not stick: a failed
compression of the wasm is dropped from its cache and tried again on the next request.

The diagnostics bench posts only to a dotted IPv4 address (the PC's LAN address, or
`EXPO_PUBLIC_DOMAIN`'s host when it is one); a tunnel hostname is refused, with a notice on screen.

### On a real iPhone, from Windows

`npm run ios:device` fetches the dev build CI made (`.github/workflows/ios-device.yml`), signs
it with a free Apple ID, installs it, and starts the server and Metro serving production JS
(`--no-dev --minify`), so the game runs as a player's does; press `r` in Metro to load an edit.
It installs only on the first run, after a native dependency changes, and when the free
7-day certificate is near expiry; only then does the iPhone need the USB cable, otherwise the app
loads over Wi-Fi. `-- --ref <branch>` uses a branch's build, `-- --reinstall` forces an install
(or puts it on another iPhone), `-- --login` signs in again. Needs Docker, `gh`, and the Apple
Devices app; the phone and PC on the same Wi-Fi.

## Deploying it

`npm run expo:web:build && npm run server:build && npm run server:prod` serves both the REST API
and the Expo web bundle, given the env in `docs/DEPLOY-RUNBOOK.md` § Secrets; `Dockerfile` builds
the same as an image (§ The container there). The host itself is undecided
(`docs/adr/0006-the-host-is-no-longer-replit.md`, #1107); `deploy/runtime.json` is the contract any
host must meet, and deploy details (the `session` table, `trust proxy`, deployment shape) are
documented in `docs/DEPLOY-RUNBOOK.md`, not here.

## Tests

Before running or picking a check — `docs/agents/checks.md`: which one catches what, what it
costs, and an index of the traps that pass every check and still ship broken (written up in
`docs/agents/traps.md`; each suite's recipe is in `docs/agents/suites.md`). The commands themselves are
`package.json`'s scripts; `npm run verify` is the local sweep.

## Database

The server applies `shared/schema.ts` itself on every start (`server/store/schemaDdl.ts`):
missing tables, columns, indexes and enum types are created, nothing is dropped or
retyped. Running the app against an empty database is all the setup there is.

```sh
npm run db:push   # only for destructive changes — dropping, retyping, renaming
```

`scripts/reset-db.mjs` empties every table, `session` included (never dropped — see
`docs/DEPLOY-RUNBOOK.md` for why), then `db:push` re-applies the schema. Redis is not touched.

It has no npm script, by design: it refuses without `ALLOW_DESTRUCTIVE=1` and `--yes` typed
by whoever runs it, and refuses outright when `NODE_ENV=production`. To really wipe a
non-production database:

```sh
ALLOW_DESTRUCTIVE=1 node scripts/reset-db.mjs --yes && npm run db:push
```

## Finding a document

Looking for anything beyond what's inline above — game rules, architecture, deploy, or which
doc owns a given topic — start at [`docs/README.md`](./docs/README.md), the index.

## Licence and contributions

**This source is public to read. It is not licensed for reuse.** There is no
`LICENSE` file and that is deliberate (#297): all rights are reserved, so it may
not be copied, modified or redistributed. Read it, learn from it, and write your
own.

Outside pull requests are not accepted. Issues are welcome — a bug report on the
live game is useful whether or not the code is reusable.
