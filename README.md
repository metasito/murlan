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

## Repository layout

Runtime, tooling, tests, docs and agent files are kept apart, and only runtime ships
(the Docker and EAS builds are allowlists; `tests/tooling/repoLayout.test.ts` holds
the separation):

| Folder | Holds |
|---|---|
| `app/`, `components/`, `context/`, `lib/`, `locales/` | The client runtime |
| `shared/` | What client and server both parse: protocol, schemas, database tables |
| `server/` | The Express + Socket.io server runtime |
| `assets/`, `public/` | Shipped media only — no docs; the one named exception is the variable source font and its licence in `assets/fonts/`, bake inputs the bundle patterns exclude |
| `modules/`, `plugins/`, `patches/` | Native module, Expo plugins, patch-package patches (build inputs) |
| `tools/`, `scripts/` | Tooling and harness: CI, loop, audit, bake/build/dev/ops scripts. Never in the runtime bundle; only the named build inputs (postinstall, Metro helpers, server assembly) enter a build context |
| `tests/` | Every suite. Never shipped |
| `docs/` | Canonical docs: product, game, architecture, ADR, legal. Index: `docs/README.md` |
| `.claude/`, `CLAUDE.md`, `AGENTS.md` | Agent entry points and harness config. Never shipped |
| `.githooks/` | The pre-push check, which `setup` turns on |
| `deploy/` | The host contract the server reads at runtime |
| `infra/` | Scripts that set up the server and its backups (`docs/OPERATIONS.md`) |

## Running it locally

```sh
npm run setup        # once per clone, and after a pull that changes tools; safe to run again
npm run server:dev   # Express + Socket.io (Node's type stripping, no build step)
EXPO_PUBLIC_DOMAIN=<host:port> npm run expo:dev   # Expo dev server, over a tunnel
npm run play         # the whole stack locally: Docker Postgres+Valkey, web build, server on :5000
```

`play` reuses the last web build while the tree is unchanged (`-- --fresh` re-exports).
For a native dev client on the same Wi-Fi (Android or iOS), `npm run dev:api` serves only
the API and sockets — no web export — and `npm run expo:dev:lan` serves its JS over the LAN,
without the tunnel's startup cost.

`setup` installs the packages, the test browser, the Claude Code skills `skills-lock.json` pins and the
plugins `.claude/settings.json` turns on, skips those you already have, then says what the machine still
lacks. The rules and review agents come with the clone. A Claude Code session names anything missing
when it starts. `setup` also turns on `.githooks/pre-push`: every push first typechecks and runs the
source scans, under two minutes, unless `npm run agent:check` has passed that commit. Node is `.node-version`'s; browser and server tests need Docker; rendering card art
needs what `docs/CARD-ART.md` lists.

Needs `DATABASE_URL`, `REDIS_URL` and the three per-purpose secrets (`SESSION_COOKIE_SECRET`,
`SOCKET_TICKET_SECRET`, `RATE_LIMIT_SECRET`) in the environment — the server fails fast on boot
without them. `node scripts/dev-stack.mjs env` prints a working local set. `server/CLAUDE.md`'s Production section has the full env contract (what's needed
only in production, `PORT`'s default).

**The web loads no CanvasKit.** The table's effects are ready-made pictures on iOS and Android
(`components/table/particleLayer.tsx`) and by a plain 2D canvas on the web
(`components/table/particleLayer.web.tsx`), so Metro's dev server (`:8081`) shows the same table as
Express does. Nothing serves CanvasKit's wasm; no page asks for it.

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
`package.json`'s scripts; before a push, `npm run agent:check` (rules 1–3).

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
