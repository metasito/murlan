# Scripts

What a person or a build runs. CI's own tools and the agents' are in `tools/`. Most have an `npm run` name:
the table in the root `README.md`.

| Path | For |
| --- | --- |
| `setup.mjs`, `toolchain.mjs`, `cloud-session.mjs` | Getting a machine or a cloud session ready |
| `ci.mjs`, `shot.mjs`, `regen.ts` | See a run's results, take screenshots, rewrite pinned records |
| `postinstall.mjs`, `health.mjs` | Run by `npm install`, and by the container's health check |
| `dev/` | The local stack, the iPhone build, a filmed play-through |
| `database/` | Migrate, back up, restore, reset |
| `build/` | The web export, the server image, size budgets, the iPhone store build |
| `metro/` | What `metro.config.js` loads |
| `fonts/`, `art/`, `sounds/` | Making the shipped fonts, pictures and audio |
| `store/` | Store pictures, the public site and their check |
| `bench/` | Measuring speed, on a server or a phone |
| `lib/` | Shared helpers |

`health.mjs`, `setup.mjs` and `postinstall.mjs` are called by path from outside this repository's own scripts (the
live server, the cloud environment, npm): moving one breaks its caller.
