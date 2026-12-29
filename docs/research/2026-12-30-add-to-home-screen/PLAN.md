# Add-to-home-screen guide

Hand-off snapshot of #2420 (2026-12-30). The issue is the live copy.

## The opportunity
On a phone browser, show a short animation of how to put the game on the home screen, so it plays like a native app.

## Why this exists
Owner (2026-12-29): "in web mobile add a short animation showing how to add to homescreen in iphone, or in android to play like native app, plenty of those exist online, can be found and reused".

## Where it stands
**No code yet** (2026-12-30). Draft PR #2419, branch `claude/a2hs-hint` (one empty commit on `2ff528146`). Nothing tested. Start with `npm ci`.

## Behaviour
- iPhone: animate Share, then Add to Home Screen. Android: an install button from `beforeinstallprompt` where offered, else the animation.
- Phone browsers only, never when already standalone, never during a match or the opening.
- Dismissible and then quiet; reachable again from Settings. Words in en, it, sq.

## Ground truth
| Where | What |
|---|---|
| `lib/device/orientation.tsx:30-37` `gainsFromHomeScreen` | iPhone detection to reuse (Safari only) |
| `app/_layout.tsx` about 128 and 140 | capture the event early; auto-show, excluding `isTableRoute` |
| `components/DialogCard.tsx:56` | the card, inside `AppModal` |
| `components/screens/innerScreens.ts:1,17`, `lib/chunk` | load lazily; only one deferred download is intended |
| `components/SettingsModal.tsx:42` | the Settings row |
| `components/table/rotateOverlay.tsx:121`, `locales/en.ts:467` | an existing text hint and its words |
| `scripts/bundle-budget.mjs:27-30` | first load 1000 KB, deferred 470,000 bytes |

## Reuse, as checked
`@khmyznikov/pwa-install` 0.7.0: MIT, 1.8 MB unpacked, depends on `inapp-spy`. `react-ios-pwa-prompt` 2.0.6: 28 KB, iPhone only, licence not returned by npm. Leaning (not final): a small animation of our own with Reanimated and Ionicons. The repo is public: reuse only with a clear licence, recorded.

## Constraints
> [!IMPORTANT]
> Icon names are literals, every modal is `AppModal`, no bare numbers in styles. The manifest is landscape but menus may be portrait. Android standalone detection needs `display-mode: standalone` and `fullscreen`. Do not touch `public/sw.js` or push code (#2413, which links to this guide).

## Definition of done
- [ ] `lib/device/installHint.ts`: event capture, eligibility, dismissal in storage, `appinstalled`.
- [ ] The animated card and the Settings row.
- [ ] Words in en, it, sq; tests; `npm run bundle:budget`; screenshots and `ui-review`.
- [ ] Seen on a real iPhone and Android phone (owner).

## Checks
While iterating: the tests the change adds. Once before pushing: `npm run agent:check`.

