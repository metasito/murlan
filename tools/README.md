# Tools

What CI and the agents run. What a person runs is in `scripts/`.

| Folder | For |
| --- | --- |
| `ci/` | What `.github/workflows/` calls: which jobs a change needs, verdicts, device helpers |
| `suites/` | What runs inside a test job: `browser/` and `native/` in that one, a file beside them in both |
| `release/` | The release itself (`release.mjs`, which a person runs too: `npm run release`), its guards, the nightly offer, app updates to phones, and the test of two versions running together |
| `agent/` | `npm run agent:check` and `test:related`, the guard on shell commands, the issue tracker over REST, worktree and process clean-up |
| `audit/` | The static layer of the full audit (`.claude/commands/audit.md`) |

## Which checks a folder runs

`TABLE` in `ci/scopeOf.mjs` is the rule and this is its reading; the first row that matches decides, and a
path in no row runs everything. Every change also runs `verify` (the node tests, whose scans read every file) and the
secret scan. `tests/tooling/ciScope.test.ts` works out what each job reads, and is red on a file whose folder skips a
job that reads it: move the file, or widen its row.

| Folder | Native | Lint | Browser, on a pull request | Build |
| --- | --- | --- | --- | --- |
| `app/` `components/` `context/` `lib/` `shared/` `locales/` `assets/` `public/` `modules/` `plugins/` `patches/`, `scripts/metro/`, dependencies, anything new | yes | yes | every spec | yes |
| The bot and match flow (four files of `lib/game/`) | yes | yes | smoke | yes |
| `server/` `migrations/` | | yes | three online specs | yes |
| `deploy/runtime.json` | | yes | smoke | yes |
| `legal/` | | | | yes |
| `tests/native/` `tools/suites/native/` `scripts/bench/` `config/` | yes | yes | | |
| `tests/e2e/` | | yes | a spec: itself; what specs share: every spec | |
| `tests/support/` | yes | yes | every spec | |
| `tools/suites/browser/` | | yes | smoke | |
| `tools/suites/` (its own files) | yes | yes | smoke | |
| `scripts/dev/` | | yes | every spec | |
| `scripts/build/` | | yes | | yes |
| `.maestro/` | | | `smokeFlowCopy.spec.ts`, which reads it | |
| The rest of `tests/`, `tools/`, `scripts/`, and `infra/` `deploy/` | | yes | | |
| `docs/` `store/` `website/` `.claude/` `.github/`, every `.md`, `Dockerfile` | | | | |

Some files are read inside, not by name. `ci.yml` runs the jobs whose own steps changed (everything, when
what stands above the jobs did); and `package.json` and a patch run the device compiles by what they hold. The compiles (`native.yml`, after the merge)
are the rows marked `compile`: `modules/`, `plugins/`, `app.json`, `eas.json`, the shipped fonts, `.github/actions/ios-app/`.

Exceptions that could not move, each a row of its own: `ci/e2e-shard.mjs` and `ci/pullRequestSpecs.mjs` (they split
the shards, so smoke), `tests/e2e/seatNameContrast.spec.ts` (a native test reads it), `suites/browser/pictureDebt.json`
(one spec reads it), `scripts/health.mjs` (the live server's health check calls it by
path), `scripts/postinstall.mjs` (npm and the image do), `scripts/lib/entry.mjs` and `proc.mjs` (nearly every tool
imports them), `scripts/dev/e2eBuildMark.mjs` (five workflows run it), `ci/easPods.rb` (the iOS compile runs it).
