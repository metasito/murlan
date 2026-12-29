# Game Center

Hand-off snapshot of #2418 (2026-12-30). The issue is the live copy.

## The opportunity
Add Apple Game Center beside the game's own accounts: silent sign-in, achievements, one leaderboard, a button to open the dashboard.

## Why this exists
Owner request (2026-12-29): "also add game center integration if possible, all to get it top notch".

## Where it stands
Research only, **no code**. Draft PR #2417, branch `claude/game-center` (one empty commit on `2ff528146`). No typecheck, lint or tests were run. Start with `npm ci`.

## Ground truth
| Where | What |
|---|---|
| `modules/murlan-orientation` | the local Expo module to copy |
| `context/AppProviders.tsx` | mount the sync under `AuthProvider` |
| `shared/http.ts:25,239` | `GET /api/ratings/me`: the score to send |
| `shared/http.ts:41,238` | `GET /api/stats/achievements`: unlocked ids |
| `lib/queries.ts` `stale.afterRound` | both reads already refresh after a round |
| `components/screens/RankingScreen.tsx` (header, about line 298) | the dashboard button |
| `docs/app-store/app-store-connect.md:75` | says Game Center is off |
| `docs/STORE-LISTING.md:210,246`, `docs/PRIVACY.md:135`, `docs/app-store/site/` | privacy text |
| `docs/GAME-DECISIONS.md:27`, `lib/game/rating.ts:48-93` | what counts, and monthly seasons |

## Decisions
- A small local module over GameKit. `expo-game-center` (1.0.1, about 11 months old) and `@mangolabs/expo-game-services` show no New Architecture support, judged from search results only.
- Additive: the game's own ranking and achievements stay the truth. Web, Android and a signed-out player are no-ops.

## Constraints
> [!IMPORTANT]
> Send the server's rating; never compute one on the phone. Skip `provisional` players (under 5 rounds), or everyone posts 1000. Ratings move halfway to 1000 each month, so the leaderboard must keep the most recent score, not the best (check App Store Connect still offers that). A native module and entitlement need a new build, not an over-the-air update. `tests/native/setup.ts` is frozen: mock per test file.

Apple's API, as checked: `GKLocalPlayer.local.authenticateHandler` can fire more than once and hands over a view controller when sign-in is needed; `GKAccessPoint.shared.trigger(handler:)` opens the dashboard (iOS 14+). Score and achievement submission signatures are **not** checked yet.

## Definition of done
- [ ] `modules/murlan-game-center/` (config, `index.ts`, podspec, Swift) with `requireOptionalNativeModule`: authenticate, submitScore, reportAchievements, openDashboard. Silent sign-in: hold the view controller and present it only on the button tap.
- [ ] `"entitlements": {"com.apple.developer.game-center": true}` under `ios` in `app.json`.
- [ ] `lib/device/gameCenter.ts`: id mapping and submission.
- [ ] Dashboard button, shown only when the module exists; words in en, it, sq.
- [ ] Tests: no-op without module or sign-in, provisional skipped, every achievement has an id.
- [ ] Module added to the `ExpoModulesProvider` grep of the `ios-build` job in `.github/workflows/ci.yml`.
- [ ] Privacy and store texts say rating and achievements go to Apple for signed-in players.

## Checks
While iterating: the tests the change adds. Once before pushing: `npm run agent:check`. CI `iOS compiles` compiles the module but proves neither signing nor sign-in: owner device check.

## Owner, after the code lands
Ids are proposals; menu names are from memory.
1. Enable Game Center on App ID `com.metasito.murlan`.
2. Create leaderboard `com.metasito.murlan.rating`: integer, high to low, most recent score.
3. Create ten achievements, 100 points each, with an image, each id prefixed `com.metasito.murlan.`: `first_win`, `runner_up`, `bombardier`, `purist`, `wild_card`, `minimalist`, `duelist`, `full_table`, `match_champion`, `iron_will` (names: `locales/en.ts:1075-1094`).
4. On the 1.0.0 version page turn Game Center on and attach all eleven.
5. Make a new EAS build and let it refresh the provisioning profile.

