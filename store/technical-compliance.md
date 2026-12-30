# Technical compliance

Each point with its proof, read on 2026-12-29 at `2d4ae6647` and on a Release simulator build of that commit.
**OK**, **To fix**, or **Owner decides**.

## Configuration

| Point | State | Proof |
| --- | --- | --- |
| Name, version, bundle id | OK | `app.json:3`, `app.json:6`, `app.json:17` |
| iPhone and iPad, landscape only | OK | `app.json:7`, `app.json:15`, `app.json:16`; [ADR-0034](../docs/adr/0034-the-ios-app-runs-natively-on-ipad.md) |
| Encryption declared exempt | OK | `app.json:19`: only HTTPS |
| No arbitrary network loads | OK | `app.json:26` |
| Local networking allowed | OK | `app.json:28`. Unused by a store build, and the local-network prompt text the Expo tools add is stripped from the Release build (its `Info.plist` has no usage description at all) |
| Icon 1024 x 1024, no alpha | OK | `assets/images/icon.png` |
| Minimum iOS 16.4 | OK | the built `Info.plist`; Apple asks for 13 or later |
| Built with Xcode 26 or later and its SDK | OK | `eas.json` names the Xcode 27.2 image, the version the local build used. The first build's log confirms it |
| `EXPO_PUBLIC_DOMAIN` in store builds | OK | `eas.json` sets it for both store profiles, held by `tests/tooling/appVersions.test.ts` |
| `ascAppId` | OK | `eas.json:45` |

## Privacy

| Point | State | Proof |
| --- | --- | --- |
| App privacy manifest: file timestamp, boot time, user defaults | OK | `app.json:31` |
| SDK manifests | OK | The built app carries 15 `PrivacyInfo.xcprivacy` files, none tracking |
| Permission prompts | OK | One, for notifications, from Friends or Settings: `components/screens/FriendsScreen.tsx:313`, `components/LanguageTrack.tsx:22`, `lib/device/pushRegistration.ts:67`; the table's own settings never ask. No camera, photos, microphone, contacts, location or tracking |
| Privacy policy reachable in the app | OK | `server/http/legalPages.ts`, opened from Settings and sign-up |
| Account deletion in the app (Guideline 5.1.1(v)) | OK | `components/SettingsModal.tsx:90`, `server/http/routes/account.ts:155` |

## Content and age

| Point | State | Proof |
| --- | --- | --- |
| Filter on usernames (Guideline 1.2) | OK | `shared/username.ts:54`, applied at `shared/httpSchemas.ts:65` |
| Report a player | OK | `components/PlayerMenu.tsx`, `server/http/routes/reports.ts:112` |
| Block a player | OK | `server/http/routes/friends.ts:152`, `server/store/friendStore.ts:400` |
| Published contact | OK | the site's `support/` page |
| "Timely responses" to reports | OK, once mail is configured | A report emails every administrator with a verified address (`server/http/reportMail.ts`), who suspends or renames the account from `/admin` (`server/http/routes/admin.ts`) |
| Minimum age 13 for an account | OK | Stated and accepted at sign-up: `locales/en.ts:285`, `components/screens/AuthScreen.tsx:38`. Not verified, and not claimed to be |
| Age signal where the law requires it (Texas, California, Brazil) | OK in code, **to try on a device** | `lib/device/ageSignal.ts`; what it leaves for later is in [ADR-0039](../docs/adr/0039-the-stores-age-signal-closes-online-play-under-13.md). The App ID needs the Declared Age Range capability before the first store build |
| No gambling, purchases or ads | OK | [`STORE-LISTING.md`](STORE-LISTING.md) §2.4 |

## The build a player gets

| Point | State | Proof |
| --- | --- | --- |
| No test screens | OK | `lib/captureRoute.ts:4`, `app/_layout.tsx:96`, `app/_layout.tsx:99`; `tests/tooling/appVersions.test.ts` keeps the flags out of `eas.json`. Nothing can read the EAS environment variables: never set a test flag there |
| Plays with no server and no network | OK | The Release build was started with nothing listening at its server address: the tutorial, the home screen and a table of bots opened and played |
| Tested on a real iPhone and a real iPad | **To fix** | Not done for this kit: simulator only. Apple expects it (Guideline 2.1(a)); it is the TestFlight step of [`README.md`](README.md) |

## Before public release

- Push invitations need Apple's key (#32). The game does not depend on them and the listing does not promise them.
