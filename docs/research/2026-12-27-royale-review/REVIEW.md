# The Murlan Royale review, and what became of each finding

2026-12-27. An independent review of the redesign (#2339, head `8684f2d`)
against `main` (`0204926b`), by agents that wrote none of it, in four slices:
correctness/security, UI/usability, tests/CI/hygiene, and the pull request's
own claims. This record is the review's provenance (rules 54–57): what was
read, what was found, and where each finding went. Delete it once the
redesign and the debt below have landed; anything still open then belongs in
an issue (rule 33).

Owner rulings taken during the review: the bundle/package identity change is
intentional; the app was never in a store, is not live and has no real
users, so nothing is migrated (ADR-0026). CI on `8684f2d` finished with all
34 check runs green, `Browser test report`, `CI gate` and `Test verdict`
included, so the shard-budget failure #2349 addressed is fixed. The look
pictures are green because #2347 re-recorded them with the owner's approval;
`look.spec.ts` and `lookScreens.spec.ts` change in #2339 only to draw alike
(`DRAWN_ALIKE`), no threshold moves.

## Disposition

| Finding | Went to |
| --- | --- |
| Identity, landscape, tablet scope, bot pacing unnamed | ADR-0026, pinned by `tests/tooling/identityDecisions.test.ts` |
| Pull request text stale; "server/, lib/game/, shared/ do not change" false | Corrected title/body prepared for the owner to post; `tools/ci/scopeManifest.mjs` prints the areas a change touches in CI, and an identity field moving without a record fails |
| Account dialogs clipped by landscape + keyboard | Fields scroll, actions pinned (`components/AccountDialogs.tsx`); `DialogCard` caps its height; browser spec reads Cancel/Save in a keyboard-height window |
| A cancelled pan of home's cards committed as a flick | `panLanding` in `components/homeCardField.ts` decides; cancelled lands back at its aim, unit-tested |
| `gameTable.playLabelGioca` named for one language | Renamed `gameTable.playLabel` in every catalogue and call site |
| Pictures drawn larger than they ship; sources absent | Named debt in `tools/ci/pictureDebt.mjs`; its count is pinned in the list and asserted against it, so raising it is a review-visible edit, not a ratchet that only shrinks; re-export criteria below |
| Bundle budget green at 99.6% with nothing said | The budget report warns under 2% headroom (`scripts/build/bundle-budget.mjs`) |
| Perf tables hand-typed, inconsistent, simulator numbers unlabelled | Evidence format below; the tables in #2339 are superseded by it |
| No auditable review record | This record |
| Deleted specs, replacement unverified | The mapping below |
| Real-device pass, sound by ear, HD sources | Debt register below, with acceptance criteria; not fixed here |
| Frozen targets moved with the code they judge (rule 52): `look.spec.ts`, `lookScreens.spec.ts`, `helpers/lookPicture.ts`, `helpers/phones.ts`, `skiaPerf.spec.ts` | Not cured by green checks, and not cured by splitting them out either: they stay in the redesign branch, with the proof that no threshold moved (`DRAWN_ALIKE` determinism only) recorded for the owner to ratify at the eventual merge to `main`. The snapshots stay with #2339 (they are judges, re-recorded by the change that moves them). `Target freeze` triggers only on pull requests into `main` (`branches: [main]`), so it does not run into `redesign/murlan-royale` at all and cannot judge this branch; when it does run, `pull_request_target` runs `main`'s copy of the workflow and script against the fetched head |
| Four race/lifecycle bugs: deferred table-open from the lobby pushed an empty game screen; a superseded language choice that failed still errored, and choosing twice switched later unpersisted; overlapping boot `auth/me` asks could land out of order and a stale 401 could undo a manual sign-in; the empty-game guard's storage read rejected unhandled | Fixed, each covered by a test written for it (`onlineRoutingInFlight`, `localeOnDemand`, `authBoot`); whether each test was seen failing before its fix is not recorded here |
| Parallel browser sweeps orphaned branches on first failure, swallowed their failures, and two left contexts open; the banner re-read loop was unbounded against a 3 s banner life | `sideBySide` waits for every branch and names every failure; contexts close in `finally`; the banner loop fails after three readings, naming the window |
| Dead CanvasKit serving: wasm route and its constants module, CSP `wasm-unsafe-eval`, production assembly shipping `canvaskit-wasm` | Removed; tests now assert skia and CanvasKit stay out of the server's packages and nothing may compile wasm. `canvaskit-wasm` remains a dev dependency for the art bake scripts |
| Invite banner suppressed while the settings sheet covered home | Suppression now requires the sheet closed |
| `tableAtRest` flake: virtual clock cannot bound real async (picture fetch/decode, fonts), fixed settle frames race runner speed | Pre-existing, spec unchanged in #2339. The fix (wait for quiescence before the measured window, never raise the zeros) touches frozen targets, so it belongs in its own target-only pull request, not with code, and is ratified with the rest at the merge to `main` |
| Menu layout coverage deferred: on pull requests only Albanian takes every window, Italian/English the shortest, full matrix nightly | A trade, floored by `parityNightly.test.ts`; owner accepts explicitly or pays the CI minutes (rule 46) |

Verified not-a-bug, with evidence in the slice reports: lazy catalogue
loading apart from the two choice bugs above (last-choice-wins, failure
fallback, persisted preload, server never resolving the web variant — held
by `tests/native/localeOnDemand.test.tsx`, `catalogsOnDemand.test.ts` and
the bundle budget's catalogue check), legal-page language handling and
escaping (`tests/server/legalPages.test.ts`, `markdownHtml.test.ts`), bot
pacing against card flight (offline tables only, once no human holds a
card; the landing gate holds the think only after a play, while a pass or
a closed trick has no flight and the think is the whole pause; notice
overlap predates the change and the pace is the recorded decision), catalogue parity, reduced-motion coverage,
accessibility wiring on the table, secret scanning, dependency removals
(`expo-linear-gradient`, `lamejs`, `glint_oro`, the art script: no dangling
reference), `entry.ts`, the Metro catalogue redirect, the `scale-is-flat`
lint guard (enabled in CI, one narrow exemption), generated text metrics
(byte-compared on regeneration), and `parity-nightly.yml` permissions and
pinning. The nightly failure tracker's title still says "pixel specs" when
only menus failed; renaming it would orphan the tracker issue it matches
by title, so it stands.

## Deleted tests: what replaced each subject

78 test files were deleted against `main`. By family, each subject is gone
with the thing it guarded, per ADR-0024/0025 and `tests/CLAUDE.md` § Deleting
one:

- **The lamp and its light** (lampSeats' old form, lampLegibility, lampRig, lampHolds,
  lampShape, lampHeld, lampFlare*, lampVariants*, seatDiscLit,
  landingShadowStill): the table is a still picture; the seat on move is
  told by its ring, light and bar, held by the rewritten `lampSeats`,
  `seatNameContrast` and `tableAtRest` specs (ADR-0025 decision 2).
- **The Skia felt and its fallback** (felt*, fallbackFeltCards,
  canvasKitWarm/Retry, tableCanvases, skiaPieceRetriesAtMount): no canvas
  felt ships; the cloth is a picture (`clothCopyFor`), and the bundle budget
  fails if CanvasKit returns to the web bundle.
- **Ambient tracks and motes** (ambient*, mote*, sway*, restEnds,
  restTrack, coneRain, emberPath, landingDust, shadowSprites,
  shadowClusterBuilds, flightShadow, cardGloss, cardLevelShade, foilGlint,
  bakeContext, air, bombFx): nothing moves at rest (rule 51, ADR-0024);
  `tableAtRest` holds the zeros and proves a play still draws.
- **Banner and notice mechanics of the old table** (bannerMakesRoom,
  bannerReportsRestingBottom, noticeMarks, vacatedBadgeFits,
  trickWinnerTagScale): notices are painted by `TableNotice` and held by
  `noticePaintLint` and the look pictures.
- **Pickers and chips of the old menus** (lobbyPickers, choiceChips,
  keyLabelTracking, linearGradientHiddenLayout): the menus are
  `MenuLayout`/`MenuCard`/`MenuButton`; `expo-linear-gradient` is gone and
  the gradient is the GPU's (`components/parts/Gradient.tsx`).
- **handFitLarge and its helper**: folded into the expanded `handFit.spec`,
  which reads drawn geometry (`drawnCards`/`drawnOverlaps`).
- **tableShake, tableShakeReducedMotion, bombBeat, bombBurst*,
  handoffEmber, webRestPause, tableAtRestCounters**: the effects they timed
  are one particle layer with one budget (ADR-0024 decision 5), held by
  `skiaPerf` counts and the reduced-motion scan. `pileFlinch` is the thin
  one: the beaten pile and its knock survive (`components/table/pile.tsx`),
  and no named test now asserts the flinch — recorded here as unverified
  replacement, not as subject gone.

## Perf evidence, from here

A speed claim in a pull request body is generated, not typed. The manifest
behind every table names: base and head SHAs; device or simulator, named as
such; window and density; CPU throttle; motion on (rule 51); the script or
spec that measured; raw samples or a link to the run that holds them; and
the budget each number is read against. A number without its manifest is a
claim, and a simulator number never stands in for a phone. The two tables in
#2339 predate this and disagree on the table at rest (42 → 0.3 against
9.6 → 8.0 ms/s); neither is cited from here.

## Debt register: what only a device, an ear or a source file can close

Each entry is done when its acceptance line is met and recorded in the pull
request that closes it. Until then it is open debt, not a silent gap.

1. **Real iPhone pass.** Signed-in screens (friends, ranking, waiting room,
   online table), landscape-plus-keyboard forms in Italian and Albanian,
   long strings at maximum Dynamic Type, battery-saver screen-recording
   lag. Accepted when: captures of each screen in motion and at rest
   (rule 55) are attached to the closing change, on a named device and iOS
   version, with no clipped control or unreachable error.
2. **Sound by ear.** The changed audio (32 mp3, flac/webm encodes) listened
   to on a phone speaker and headphones: deal, throw, bomb, trick win,
   music loop seam. Accepted when: the listener, device and verdict per
   sound are recorded; a sound that runs past the pause after it is held by
   `tests/tooling/soundAssets.test.ts` already.
3. **Picture re-export.** The 70 pictures in `tools/ci/pictureDebt.mjs`
   re-exported from source at their wanted sizes, framing and transparent
   margins kept, sources committed or their absence re-recorded. Accepted
   when: entries leave the debt list because the files reach the wanted
   size, and the bundle budget still holds with headroom named.
4. **Opening weight.** The opening picture ships at about 97 KB
   (`assets/images/home/opening.webp`); #2339's body's 665 KB against
   144 KB before is stale and not cited. Keep it lazy or streamed so the
   first load's headroom is restored. Accepted
   when: `npm run bundle:budget` reports headroom above the 2% warning on
   the shipped build, with the opening's skip and screen-reader path
   unchanged.
