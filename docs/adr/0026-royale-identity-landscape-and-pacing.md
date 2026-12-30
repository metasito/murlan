# 0026. Murlan Royale's identity, landscape, tablet scope and bot pacing

**Status:** Accepted; decision 3 superseded by ADR-0034
**Date:** 2026-12-27

## Context

The redesign (#2339) changed four things a reviewer could not tell apart from
accidents: the bundle/package identity, the orientation policy, the tablet
scope, and how fast bots play a round out at an offline table once no human
there holds a card. The
owner ruled on 2026-12-27: the identity change is intentional, the app was
never in a store, it is not live, and it has no real users. `store/STORE-LISTING.md`
already describes the result: iPhone only, `com.metasito.murlan`.

## Decision

1. **Identity.** `ios.bundleIdentifier` and `android.package` are
   `com.metasito.murlan`, replacing `com.murlan.cardgame`. Because the app
   was never published, there is no listing to migrate, no install to upgrade
   and no push credential, deep-link association or store record to carry
   over; the first submission is made under the new identity, with its own
   provisioning and signing. Changing either identifier again is a new
   decision recorded here, not a config edit.
2. **Landscape.** The native app is landscape only, every screen
   (`app.json` `orientation`, the runtime lock in `lib/device/orientation.tsx`,
   and `AppModal`'s landscape-only `supportedOrientations`). Browser menus
   do both orientations; the web table asks for landscape. The cost is
   accepted knowingly: forms are designed for a short, wide screen with the
   keyboard up — scrollable bodies, pinned actions, errors that move to a
   words line instead of pushing keys away — and a screen that cannot meet
   that in landscape is a defect, not a reason to unlock portrait for one
   route. The portrait path for mounted or portrait-locked players is
   given up; the web build is their way in.
3. **Tablet scope.** `ios.supportsTablet` stays `false`: the iOS app is an
   iPhone app, and an iPad runs it in compatibility mode. Tablet-sized
   layouts are a web and Android-tablet property, tested at those windows;
   no claim, screenshot or store text promises a native iPad layout.
   Flipping it needs a real-iPad pass and a record superseding this one.
4. **Bot pacing.** Offline tables only (`playingOut` in
   `lib/game/turnSchedule.ts` requires `table === "offline"`), once no
   human at the table holds a card, a bot thinks `PLAYING_OUT_THINK_MS`:
   100 ms after a play or a pass, 450 ms after a trick closes, 500 ms
   after a bomb, a royal straight or a hand emptied. The landing gate
   holds that think only after a play, so there it is time after the
   thrown card lands, not time instead of the flight; after a pass or a
   trick closing there is no flight to wait for, and the think is the
   whole pause. Online tables keep the ordinary `BOT_THINK_MS`. The
   longer pauses are the ones a watcher needs to read what happened. A
   pacing change is its own pull request with filmed before/after, never a
   rider in a redesign.

## Consequences

- First store submission, provisioning, push credentials and associated
  domains are all created fresh under `com.metasito.murlan`; nothing is
  migrated because nothing was published.
- Every form surface must stay usable at landscape phone height with the
  keyboard up, in English, Italian and Albanian; that is checked on a real
  device before release, and the check is named in the pull request.
- Picture-resolution and layout claims name their window and platform; an
  iPad column describes Safari there, not the iOS app.
- `tests/tooling/identityDecisions.test.ts` pins `app.json` to decisions
  1–3, so the config cannot drift from this record silently.
