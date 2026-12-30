# 0042. Game Mode belongs to the phone, and the app keeps what it declares

**Status:** Accepted
**Date:** 2026-12-30

## Context

The owner: "entering game mode when starting game? Implement", then "game mode in android too". Read on 2026-12-30:

| | iPhone, iPad | Android |
| --- | --- | --- |
| Switched on by | The system, when a declared game [fills the screen, until it is quit](https://support.apple.com/105118) | The system, while an app declared a game [is in front](https://android.googlesource.com/platform/frameworks/base/+/refs/heads/main/services/core/java/com/android/server/app/GameManagerService.java) (`handleUidMovedToTop`: power mode `GAME`) |
| Declared by | [`LSSupportsGameMode`](https://developer.apple.com/documentation/bundleresources/information-property-list/lssupportsgamemode), iOS 18.6; [`GCSupportsGameMode`](https://developer.apple.com/documentation/bundleresources/information-property-list/gcsupportsgamemode) from 18.0 | [`appCategory="game"`](https://developer.android.com/games/optimize/adpf/gamemode/gamemode-api), already set by `plugins/withGameCategory.js` |
| For one match | No API found | `setGameState`, Android 13, below |
| The player's choice | On or off, for each game | Standard, Performance or Battery, in the phone's game controls |

On Android an app that declares a mode takes it over: the system then
[applies none of its own savings](https://developer.android.com/games/optimize/adpf/gamemode/gamemode-api) in that mode.

## Decision

1. **iOS declares both keys.** `LSApplicationCategoryType` is left out: Apple lists it
   [for macOS only](https://developer.apple.com/documentation/bundleresources/information-property-list/lsapplicationcategorytype).
2. **Android's Battery mode is declared and kept**: the app then asks for 60 Hz instead of the display's highest rate.
   Google names [a lower refresh rate](https://developer.android.com/games/optimize/adpf/gamemode/gamemode-api) as what a game does there.
   It is the one thing left to save, since a table at rest draws nothing (rule 51).
3. **Performance is not declared.** Standard already asks for the highest rate and holds nothing back, so the mode would
   be a name with nothing behind it.
4. **[Downscaling](https://developer.android.com/games/optimize/adpf/gamemode/gamemode-interventions) is refused**: it blurs
   card indices to save GPU time this table does not spend. A lower frame rate the system applies is still allowed: motion is
   timed, so it stays right.
5. **`setGameState` is not called.** In Android's own source it is dropped for apps that are not games, and the gameplay state is
   logged and passed to privileged listeners only. The one effect, a boost of at most five seconds, needs both `isLoading` and
   Performance mode, and a deal loads nothing. A phone maker may do more with it; none documents that.

## Consequences

- The power boost covers the whole app while it is in front, menus included. No part of it follows a match, on either system.
- On a phone whose screen is 60 Hz, Battery mode changes nothing.
- Samsung's own game list is not known to read any of this: it
  [lists games installed from the Play Store or Galaxy Store](https://www.samsung.com/ae/support/mobile-devices/how-to-activate-and-use-game-launcher-on-your-galaxy-phone/).
- Declaring Performance, or calling `setGameState`, needs something real behind it first: a heavier look, or a loading screen.
- Unmeasured on a phone: the rate in each mode (`docs/engineering/perf/DEVICE-MATRIX.md`, `android-120`).
