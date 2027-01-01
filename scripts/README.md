# Scripts

What a person or a build runs. CI's own tools and the agents' are in `tools/`. Most have an `npm run` name:
the table in the root `README.md`.

| Path | For |
| --- | --- |
| `setup.mjs`, `toolchain.mjs`, `cloud-session.mjs` | Getting a machine or a cloud session ready |
| `ci.mjs`, `shot.mjs`, `gallery.mjs`, `regen.ts` | See a run's results, take screenshots, fetch a device run's, rewrite pinned records |
| `ios-device.mjs`, `ios-control.mjs`, `play-check.mjs`, `server-prod.mjs` | The iPhone build, touching that iPhone, a filmed play-through, the built server |
| `postinstall.mjs`, `health.mjs` | Run by `npm install`, and by the container's health check |
| `dev/` | The local stack, which the browser tests run on |
| `database/` | Migrate, back up, restore, reset |
| `build/` | The web export, the server image, size budgets |
| `metro/` | What `metro.config.js` loads |
| `fonts/`, `art/`, `sounds/` | Making the shipped fonts, pictures and audio |
| `store/` | Store pictures, the public site and their check, the iPhone store build, testers' feedback, a phone crash read back as files and lines |
| `bench/` | Measuring speed, on a server or a phone |
| `lib/` | Shared helpers |

`health.mjs`, `setup.mjs` and `postinstall.mjs` are called by path from outside this repository's own scripts (the
live server, the cloud environment, npm): moving one breaks its caller.
