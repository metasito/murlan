# 0039. The stores' age signal closes online play to a player under 13

**Status:** Accepted
**Date:** 2026-12-30

Not legal advice: this records what the platforms offer and what the app does with it.

## Context

Accounts are for players of 13 and over, which a player states at sign-up and nothing checks. State
laws now have Apple and Google tell an app the age band of the store account, and expect the app to
ask: Texas since June 2026, California from 1 January 2027, Utah, Louisiana and Alabama announced
([Apple](https://developer.apple.com/support/age-assurance/),
[Google](https://developer.android.com/distribute/age-appropriate-experiences/regional-protections)).
Both stores do the same for Brazil. An app that has received the band is taken to know it.

What the platforms give, read on 2026-12-30:

| | iPhone, iPad | Android |
| --- | --- | --- |
| Does the law here ask? (never on Vision Pro, where the call crashes; such a player is like any other answer) | `isEligibleForAgeFeatures`, iOS 26.2 | `getApplicableAgeFeatures`, Play Age Signals 0.0.6 |
| The band | `requestAgeRange`; the law of the place may replace the ages the app names | `checkAgeSignals`, after `requestAgeSignalsAccess` says `SHARED` |
| A prompt | Where a player may refuse (Brazil). Texas and California share without one | None where sharing is mandatory. Elsewhere, "Ask before sharing" shows one |
| Allowed use | Age-appropriate experiences and legal duties | [The same only](https://developer.android.com/google/play/age-signals/overview#terms-service): no analytics, profiling, advertising or passing on |

`expo-age-range` wraps both, except the first Android question: it carries 0.0.4 (59.0.1 too), so on
Android it answers "unknown".

## Decision

1. **`lib/device/ageSignal.ts` decides**, and answers one thing: whether the store says this player is
   under 13. Its callers are the root layout, which starts it, `AuthContext` and the sign-in screen.
2. **It asks only where the platform says the law requires it.** Expo's advice is to ask on "unknown"
   too; that would prompt players no law covers. A twenty-line module, `modules/murlan-age-features`,
   asks Google's question; that half goes when `expo-age-range` can. Its iOS half says this is Vision Pro.
3. **Under 13**: the session on the device ends, and the sign-in screen, which every online door leads
   to, says why and offers the bots. Offline play is whole. Nothing on home or at the table changes.
4. **Every other answer changes nothing**: 13 and over, a band drawn across 13, refused, not verified,
   an error, an older system, a build the store did not install, the web. Sign-up then rests on what
   the player states. An API that fails must not lock an adult out.
5. **It is asked after the first screen is drawn, at each start, and never waited for.** While the
   question fails it is asked again as the connection changes; once refused, not before the next start.
6. **The band stays in memory** and goes when the app closes. It is not stored, sent or logged. Our
   server sees an ordinary sign-out.
7. **The entitlement is in `app.json` for every build.** The sideloaded ones (`ios-device.yml`,
   `ios-bench.yml`) are compiled with `CODE_SIGNING_ALLOWED=NO`, so they carry no entitlements for a
   free Apple ID to be refused, as they already carry none of push or associated domains.

## What 1.0.0 does not do

- **Significant changes.** Texas wants a parent's approval, and an adult told, before a significant
  change to an app already installed. A first version has none. The first update that changes the age
  rating, what is collected or how players meet needs this built first: Apple's PermissionKit, which
  `expo-age-range` does not wrap, and Play Console's Age signals page with `significantChangeStatus`.
- **Consent withdrawn.** Apple stops the app from opening on the child's device and Google stops its
  use, with nothing from us. Both also tell the developer (Apple's `RESCIND_CONSENT` server
  notification, Google's list of `installId`s). We receive neither: matching one to an account would
  mean keeping an identifier for children, and an account under 13 cannot be used on that device.
- **Accounts made before the signal.** One used by a child is signed out, not deleted, because the
  server is not told. A parent writes to us, as `legal/PRIVACY.md` says.
- **13 to 17.** Treated as an adult is: no chat, purchase, advertising or shared location exists to limit.
- **`VERIFICATION_REQUIRED`** (Google, age not verified yet) changes nothing; Google asks the player
  itself in the Play Store.
- **A changed app is not detected.** The check runs on the device, and an edited build could skip it.

## Consequences

- The App Store's "Age assurance" question is answered Yes: Apple's definition names this API.
- The owner must enable the Declared Age Range capability on the App ID: EAS CLI 28.5.0 does not
  know it, so a store build fails to sign without it. On Play, the default bands suit: custom ages
  would have to keep 13.
- **No real answer has been seen yet.** Apple's sandbox (iOS 26.2, Settings, Developer, Sandbox Apple
  Account, Age Assurance) and an Android build installed from a Play test track are the first.
  Unknown until then: whether Apple shows its sheet again at the next start after a refusal.
