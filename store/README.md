# Publishing Murlan Royale 1.0.0 on the App Store and Google Play

The list to follow, top to bottom. Decided and tracked in #2400.

| Here | What |
| --- | --- |
| `metadata/` | Every App Store text field, one file each, named as `fastlane deliver` names them. Google Play takes its names and descriptions from here too |
| `play/` | What only Google Play asks: short descriptions, release notes, icon, feature graphics, a 16:9 set of pictures and `alt.json`, their words for screen readers |
| `screenshots/` | The pictures, and their words in `captions.json` |
| `posters/` | The campaign's posters for social posts, not for App Store Connect |
| `art/` | The game's reaction pictures rendered large, for the posters |
| `campaign.md` | Slogans, the look, post ideas and hashtags |
| `sq/` | The Albanian texts |
| [`website/`](../website/README.md) | The public site's words, app screens and legal translations |
| [`app-store-connect.md`](app-store-connect.md) | What to type on each page of App Store Connect |
| [`play-console.md`](play-console.md) | What to type on each page of Google Play Console, and its order |
| [`technical-compliance.md`](technical-compliance.md) | What is ready, what is not, and the choices left |
| [`research.md`](research.md) | Competing games and search words |

```
npm run store:check              what is still missing; add "-- --live" to open the addresses too
npm run store:shots              makes every picture again (macOS, Xcode, Maestro, Docker)
npm run store:posters            makes the posters again (any machine)
npm run store:play               makes the Google Play pictures again (any machine with Docker)
npm run store:screens            takes the app screens the site shows (any machine)
npm run store:site -- <folder>   writes the public site into its own repository
```

## Steps

| # | Step | Who | Where | Issue | State |
| --- | --- | --- | --- | --- | --- |
| 1 | Publish the site at <https://murlanroyale.com/>, the address in `metadata/*/` | Agent | § The public site | #2404 | Done |
| 2 | Read the terms with a lawyer, or accept them, and remove the draft notice from them and both translations. Then generate and push the site again: `store:check -- --live` fails while the published pages are older | Owner, then agent | `legal/TERMS.md`, `website/*/terms.md` | #44 | Open |
| 3 | Read-through by native speakers | Owner | § Sentences to read again | #44 | Open |
| 4 | Choose the host, put the server on a domain of yours, HTTPS only. A rehearsal machine serves `game.murlanroyale.com` | Owner | `docs/operations/HOSTING.md` § Addresses | #1107 | Done |
| 5 | Turn on mail | Owner | `docs/operations/DEPLOY-RUNBOOK.md` | #875 | Done |
| 6 | Confirm the administrator account's email, so that reports reach it, and decide who else reads them | Owner | `/admin` on the server | #44 | Open |
| 7 | Accept Apple's agreement and declare the EU trader status | Owner | [§1](app-store-connect.md) | #44 | Open |
| 8 | Create the app record, and copy its Apple ID into `ascAppId`. `eas submit` reads your Apple account from `EXPO_APPLE_ID` in your terminal | Owner | [§2](app-store-connect.md), `eas.json` | #27 | Done |
| 9 | Set `EXPO_PUBLIC_DOMAIN` in the EAS `preview` and `production` environments. Builds have it from `eas.json`; app updates read it only there | Owner | expo.dev | #1107 | Before the first update |
| 10 | `npm run store:check -- --live` says the kit is complete | Agent | | #2400 | After 1 and 2 |
| 11 | Build and upload on a Mac: `npm run ios:store` ([how](app-store-connect.md#building-and-uploading-on-a-mac)), free, from a clean `main` whose CI passed. Or `eas build --platform ios --profile production`, which uses paid build credit. First, at developer.apple.com, Identifiers, the App ID: enable Declared Age Range, or signing fails | Owner | `eas.json` | #27 | After 4 and 8 |
| 12 | Only after an EAS build, upload it: `eas submit --platform ios --profile production` | Owner | `eas.json` | #27 | After 11 |
| 13 | TestFlight on a real iPhone and on a real iPad, which [ADR-0034](../docs/adr/0034-the-ios-app-runs-natively-on-ipad.md) still owes: the review notes step by step, one online match with a second person, sound, rotation, no network, account deletion, and each [sandbox age](https://developer.apple.com/documentation/storekit/testing-age-assurance-in-sandbox) | Owner | `metadata/review_information/notes.txt` | #44 | After 12. Up to 100 people of your own App Store Connect team test at once. Anyone else is an external tester: the first build then goes through Apple's beta review, which asks for a beta description and a feedback email |
| 14 | Make the demo account on the production server and confirm its email | Owner | App Store Connect only | #44 | After 4 |
| 15 | Type in texts and answers, upload the pictures | Owner | [`app-store-connect.md`](app-store-connect.md) | #44 | After 8 |
| 16 | Submit for review, with manual release | Owner | [§6](app-store-connect.md) | #44 | Last |
| 17 | Release. The "Update" button (`lib/storeListing.ts`) opens the App Store page from then on; before it, that address leads nowhere | Owner | | #27 | After approval |

**Google Play** follows [`play-console.md`](play-console.md), top to bottom, with steps 2 to 6, 9 and 14 above shared. Start its § 1 early: a new personal
account needs 12 testers for 14 days in a row before it may publish.

Push invitations (#32) can follow in a later version.

## Pictures

`large-*` is 2868 x 1320 (iPhone 6.9-inch), `medium-*` is 2622 x 1206 (iPhone 6.3-inch) and `pad-*` is 2752 x 2064 (iPad 13-inch), landscape, JPEG. Albanian has the large
size only: it is for the public site, since App Store Connect has no Albanian. The names and the ranking in them are invented, and the
online table is a real one, played on a local server.

Each is a poster: the app's own screen, untouched, in a phone or a tablet, with a headline and the game's art round it, and in two of the phone ones a piece of that screen enlarged. `scripts/store/designs.ts` holds the six designs, and `onPad` there turns each into the tablet's.

`fastlane deliver` wants the images directly in `screenshots/<language>/` and refuses a language it does not know, so
to use it copy the `en-US` and `it` pictures out of `iphone/` and `ipad/` first, and the `en-US` ones into `en-GB/` too. By hand, drag them in number order.

From April 2027 an app built with the iOS 27.1 SDK or later also needs iPhone Duo pictures. Version 1.0.0 does not if it is sent before.

## The public site

App Store Connect wants a support page and a privacy policy that open without a login. The site is a
separate repository for GitHub Pages, served at `murlanroyale.com`: home (with "Play now" to the web game),
support, privacy, terms and account deletion in English, Italian and Albanian.

- **The home page** is one poster a moment. Its big headlines and white labels are the store pictures' own, from
  `screenshots/captions.json`; the rest is `website/<language>/home.json`. The scenes are `SCENES` in
  `scripts/store/designs.ts`, drawn live by `scripts/store/siteHome.ts`, and `SHARE` there is the picture a shared link shows.
  The app screens in the phones are `website/<language>/*.webp`: run `npm run store:screens` when those screens change.
- **Coming soon.** The page has no store link until the app is out. After the release, put the App Store address in
  place of `soon`.
- **One source.** `legal/PRIVACY.md` and `legal/TERMS.md` stay the only originals, for the server and the site. The
  site is generated and never edited.
- **Kept in step.** After a change to either, update the translations in `website/`, run `npm run store:site` and
  push the site. `npm run store:check` fails while a translation is older than its original.
- **Translations are drafts.** Once a lawyer or a native speaker has approved them, moving them beside the originals as `PRIVACY.it.md`
  and so on makes the server serve them as well (`server/http/legalPages.ts`).

## Sentences to read again

By a native speaker. Nobody has yet.

- **Italian and Albanian:** `play/alt.json`, `play/it-IT/`, `play/sq/`.
- **Italian:** all of `metadata/it/description.txt`, above all "goditi il silenzio" and "Senza trucchi"; the headlines in both `captions.json`; `website/it/`, `home.json` first.
- **Albanian:** everything in `sq/` and `website/sq/`, `home.json` first, above all "shiko si hesht tavolina", "Thuaje tënden" and "Pa hile"; the headlines, above all "Fiks për ty"; the store name "Beteja Letrash"; the en-GB keywords.
- **English:** "watch the table go quiet" and "Think you can beat all three?".
