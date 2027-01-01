# Murlan

The Albanian card game Murlan, for the web and phones: one Expo app, and an Express + Socket.io server that also
serves the web version. English, Italian and Albanian.

Live: the game at <https://game.murlanroyale.com>, the website at <https://murlanroyale.com>.

## I want to…

| To | Go to |
| --- | --- |
| Run it on my machine | [Start](#start) |
| Find a command | [Commands](#commands) |
| Find a file | [What is where](#what-is-where), then [`docs/MAP.md`](docs/MAP.md): one row for each thing you may change |
| Find a document | [`docs/README.md`](docs/README.md) |
| Change something and ship it | [From a change to players](#from-a-change-to-players) |
| Release, or fix the live game | [`docs/operations/HOSTING.md`](docs/operations/HOSTING.md) § Day to day |
| Publish on the App Store | [`store/README.md`](store/README.md) |
| Know the rules of the game | [`docs/product/GAME-RULES.md`](docs/product/GAME-RULES.md) |
| Set an environment variable | [Settings](#settings) |
| Work here as an agent | [`CLAUDE.md`](CLAUDE.md) |

## Start

```sh
npm run setup    # once per clone, and after a pull that changes tools; safe to run again
npm run play     # the whole game on http://localhost:5000, with its own database
```

`setup` installs the packages, the test browser and the Claude Code skills and plugins this repository pins, turns
on the pre-push check, then says what the machine still lacks. Node is `.node-version`'s; `play` and the browser
and server tests need Docker. `play` reuses the last web build while nothing changed (`-- --fresh` builds again).

## Commands

| Command | Does |
| --- | --- |
| **Run** | |
| `npm run play` | The whole game locally: databases, web build, server on `:5000` |
| `npm run server:dev` | The server alone, restarting on a change |
| `npm run expo:dev` | The app with live reload, over a tunnel; needs `EXPO_PUBLIC_DOMAIN=<host:port>` |
| `npm run dev:api` and `npm run expo:dev:lan` | The same for a phone on your Wi-Fi: server, then app |
| `npm run ios:device` | The app on your iPhone, from Windows ([below](#on-a-real-iphone-from-windows)) |
| `npm run ios:control -- <command>` | See and touch that iPhone from the PC ([`device-runs.md`](docs/agents/device-runs.md) § Driving the iPhone from Windows) |
| `npm run ios:store` | On a Mac: build the iPhone app and upload it to App Store Connect |
| `npm run crash -- read <id>` | An iPhone or Android crash, as files and lines ([`OPERATIONS.md`](docs/operations/OPERATIONS.md) § App crashes) |
| `npm run expo:web:build && npm run server:build && npm run server:prod` | What production runs, without the image |
| **Check** | |
| `npm run agent:check` | Everything worth running before a push: types, lint and the tests your change can break |
| `npm run test:related` | Only those tests |
| `node scripts/ci.mjs [pr\|branch\|sha] [--wait]` | What CI said, with the failing tests |
| `node scripts/shot.mjs <screen>` | A screenshot of any screen (`--list`) |
| `node scripts/gallery.mjs [branch]` | The newest pictures of every screen on iPhone and Android, side by side ([how to take them](docs/agents/device-runs.md)) |
| **Database** | |
| `npm run db:generate` | A migration from an edited `shared/schema.ts`; before launch, `npm run regen` |
| `npm run db:backup` | A dump taken by hand |
| `ALLOW_DESTRUCTIVE=1 node scripts/database/reset-db.mjs --yes` | Empties every table; refuses in production |
| **Store and website** | |
| `npm run store:check` | What the App Store listing still lacks |
| `npm run store:feedback` | What TestFlight testers sent ([set up](store/app-store-connect.md#reading-testers-feedback)) |
| `npm run store:site -- <folder>` | Writes the website |
| **Production** | |
| `npm run release -- <target>` | Releases by hand: `status`, `game`, `db`, `redis`, `site` or `all` ([`HOSTING.md`](docs/operations/HOSTING.md) § Releasing) |
| **Pinned records** | |
| `npm run regen` | Rewrites what the tests pin, after a change made on purpose |

The rest are in `package.json`. [`docs/agents/suites.md`](docs/agents/suites.md) has a recipe for each test suite.

## From a change to players

1. Branch, change, and run the test you touched.
2. `npm run agent:check`, then push. The pre-push hook runs it if you did not.
3. Open a pull request. CI runs what the change can break; **CI gate** green means it may be merged.
4. Merging builds a server image. **Nothing reaches players yet.**
5. GitHub → Actions → **Release** puts it live, web included ([`HOSTING.md`](docs/operations/HOSTING.md) § Releasing).
6. The phone apps take their code from an app update or a new store build
   ([`OPERATIONS.md`](docs/operations/OPERATIONS.md) § Publishing an app update without the stores).

## What is where

| Folder | Holds |
| --- | --- |
| **The app** | |
| `app/` | Screens, one file a route |
| `components/`, `context/` | What screens are made of, and the state behind them |
| `lib/` | Logic: `lib/game/` is the rules and the bots, run by phone and server alike |
| `locales/` | Every word on screen; `en.ts` is the source, the others translate it |
| `assets/`, `public/` | Pictures, sounds and fonts; what the web serves as it is |
| `modules/`, `plugins/`, `patches/` | Native code of our own, Expo plugins, fixes to packages |
| **The server** | |
| `server/`, `migrations/` | The server, and its database as SQL files it applies on start |
| `shared/` | What app and server both read: messages, schemas, tables |
| **Running it** | |
| [`infra/`](infra/README.md) | Scripts that build the machine and its backups |
| [`deploy/`](deploy/README.md) | The contract a release and a host must meet |
| `Dockerfile`, `.github/` | The server's image, and CI |
| **Published elsewhere** | |
| [`store/`](store/README.md) | App Store texts and pictures |
| [`website/`](website/README.md) | The public site's words and screens |
| [`legal/`](legal/README.md) | Privacy policy and terms |
| **Working on it** | |
| [`docs/`](docs/README.md) | Product, engineering, operations, decisions, agent rules |
| `tests/` | Every test |
| [`scripts/`](scripts/README.md) | What a person or a build runs |
| [`tools/`](tools/README.md) | What CI and the agents run |
| [`config/`](config/README.md) | Settings of tools that need no place at the root |
| `.claude/`, `.maestro/`, `.githooks/` | Agent commands and hooks, phone test flows, the pre-push check |

Loose files at the root are there because a tool looks nowhere else. The three to read are `CLAUDE.md` (how
agents work here), `CONTEXT.md` (what each word means) and `PRODUCT.md` (what the design skill is told).
Only runtime ships: the image and the phone build take named files and nothing else
(`tests/tooling/repoLayout.test.ts`).

## Settings

- **Server:** it refuses to start without `DATABASE_URL`, `REDIS_URL` and three secrets
  (`SESSION_COOKIE_SECRET`, `SOCKET_TICKET_SECRET`, `RATE_LIMIT_SECRET`). `npm run play` sets them for you, and
  `node scripts/dev/dev-stack.mjs env` prints a working local set. Every variable, production's too:
  [`DEPLOY-RUNBOOK.md`](docs/operations/DEPLOY-RUNBOOK.md) § Secrets.
- **App:** `EXPO_PUBLIC_DOMAIN` is the server a phone build talks to; on the web it is the page's own.
- **Production's values** are in Coolify, GitHub and expo.dev, never here
  ([`HOSTING.md`](docs/operations/HOSTING.md) § Settings, once).

## Good to know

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

## Licence and contributions

**This source is public to read. It is not licensed for reuse.** There is no
`LICENSE` file and that is deliberate (#297): all rights are reserved, so it may
not be copied, modified or redistributed. Read it, learn from it, and write your
own.

Outside pull requests are not accepted. Issues are welcome — a bug report on the
live game is useful whether or not the code is reusable.
