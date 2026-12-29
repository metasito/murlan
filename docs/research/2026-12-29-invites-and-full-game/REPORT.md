# Invites and what a full game needs (2026-12-29)

Research behind #2412 to #2415. Mockups (private): https://claude.ai/artifact/72BJJPR47pH3oQ3TARnMsH

## Invites in other games

[S] = search summary or third-party page, unverified. Unmarked = fetched primary page.

### Games
- **Lists/rows:** Rocket League splits Party / Online / Offline [S] ([Epic](https://epicgames.com/help/c-202300000001622/c-202300000001682/how-do-i-use-my-friends-list-in-rocket-league-a202300000015297)). Clash Royale shows a green dot and online count [S] ([Supercell](https://support.clashroyale.com/hc/en-us/articles/49484915081755-Friends)). No source found for sorting rules, search, or Invite/Invited/In game row states.
- **Link/code fallback:** UNO! offers in-game invites to online friends plus an external link [S] ([Mattel163](https://www.mattel163.com/support)). Ludo King: room code with WhatsApp share [S] ([guide](https://candid.technology/how-to-play-ludo-king-whatsapp-friends/)). Plato: link or contacts ([Plato](https://platoapp.com/en/games/voice)) [S]. Among Us: list invite or lobby code; its 2022 launch had no online status ([Innersloth](https://www.innersloth.com/friends-list-out-now-emergency-meeting-34/)).
- **Lifetime:** lichess real-time challenges expire after 20 s unless the sender keeps a stream open ([spec](https://raw.githubusercontent.com/lichess-org/api/master/doc/specs/tags/challenges/api-challenge-username.yaml)). Chess.com live: "a few minutes", friend must be online; Daily stays open ([help](https://support.chess.com/en/articles/8588467-how-do-i-play-a-friend)). Clash Royale about 1 min [S] ([guide](https://clashmasters.in/blog/how-friendly-battle-works)). Discord channel invites default to 24 h via API, max 7 days ([docs](https://docs.discord.com/developers/resources/channel)); a cold-start game join is held 180 s ([SDK](https://docs.discord.com/developers/discord-social-sdk/development-guides/managing-game-invites)).
- **Stale tap:** no source found documenting the screen shown.
- **Cooldown/limits:** Words With Friends nudge: once per 24 h [S] ([third party](https://whitelabelsoftwares.com/words-with-friends/)). Chess.com has a challenge limit, number unpublished [S] ([forum](https://www.chess.com/forum/view/help-support/challenge-limit)). No invite resend cooldown documented.
- **Opt-out/block:** Among Us: lobby-invite notification toggle and block ([Innersloth](https://www.innersloth.com/friends-list-out-now-emergency-meeting-34/)). 8 Ball Pool: challenges limitable to friends, not off [S] ([Miniclip](https://support.miniclip.com/hc/en-us/articles/6630561650833--Settings-Guideline)). Plato block stops chat, friend requests and joining your games; "Show Online to Friends" toggle [S] ([FAQ](https://platoapp.com/en/faq)).
- Not covered by any usable source: Zynga Poker limits, Apple Game Center invite expiry, Clash of Clans.

### Platform
- **iOS web push:** 16.4+, Home Screen web apps only (manifest `display: standalone|fullscreen`), permission from a user tap ([WebKit](https://webkit.org/blog/13878/web-push-for-web-apps-on-ios-and-ipados/)). Safari revokes permission if a push shows no notification ([Apple](https://developer.apple.com/documentation/usernotifications/sending-web-push-notifications-in-web-apps-and-browsers)).
- **Declarative Web Push:** iOS 18.4+; JSON with `web_push: 8030`, `notification.title`, `navigate`; no service worker needed; backwards compatible ([WebKit](https://webkit.org/blog/16535/meet-declarative-web-push/)).
- **Web Push headers:** `TTL` required (seconds); `Topic` max 32 base64url chars, replaces an undelivered message ([RFC 8030](https://www.rfc-editor.org/rfc/rfc8030.txt)). Apple: TTL must be positive, max 30 days; payload 4 KB ([Apple](https://developer.apple.com/documentation/usernotifications/sending-web-push-notifications-in-web-apps-and-browsers)). Topic does not by itself replace an already shown notification; use the Notification `tag` (general web knowledge, unverified, especially on iOS).
- **APNs:** `apns-expiration` is epoch seconds, 0 = one attempt, best effort; `apns-collapse-id` max 64 bytes, merges ([Apple](https://developer.apple.com/documentation/usernotifications/sending-notification-requests-to-apns)).
- **Expo:** `ttl` (seconds, wins) or `expiration`; default 4 weeks. `collapseId` on both platforms (iOS also replaces displayed ones); `tag` Android; `threadId` groups without replacing; `MessageRateExceeded` per device ([Expo](https://docs.expo.dev/push-notifications/sending-notifications/)).
- **HIG:** Time Sensitive only for things happening now or within the hour; offer in-app notification settings ([Apple](https://developer.apple.com/design/human-interface-guidelines/managing-notifications)).

### Recommendations (4-player card game; design judgement, numbers are proposals)
1. One sheet: friends sorted online, then recently played with, then A-Z. Search only past about 10 friends.
2. Row states: Invite, Invited (countdown), In game, Joined; offline rows say "Notify".
3. An invite lives as long as the room is open, capped at 10 min; the server decides validity.
4. Stale tap: say why (room full, game started, host left, expired), with "Create a room" or "Ask to join".
5. Cooldown 60 s per friend per room; server cap about 10 pushes per sender per hour; a declined friend stays disabled for that room.
6. Push: TTL equal to remaining invite life; collapseId/Topic/tag keyed on room plus sender (fit 32 chars); `threadId` per sender. Assume a delivered push cannot be recalled.
7. Always show "Share link" (system share sheet) and a short room code. It is the only route to iOS Safari users who have not installed to Home Screen.
8. Ask push permission on a tap, after a first friend game, never at launch.
9. Settings: invites from friends on/off, mute a friend, block (stops invites and joining), hide online status.

## The game today

### 1. Auth today

- **Methods:** username + password, email required at sign-up (`server/http/routes/auth.ts:321,360`; `components/screens/AuthScreen.tsx`; `context/AuthContext.tsx:181-198`; `shared/schema.ts:17-56`). No third-party login.
- **Guest:** offline and pass-and-play need no account. Online needs one.
- **Verification and reset:** built (`auth.ts:475-600`, `app/verify-email.tsx`, `app/recover.tsx`), but no mail is sent in production until configured (#875, depends on host #1107).
- **Also:** change password (`auth.ts:420`), add email (`:452`), rename, data export, in-app deletion (`routes/account.ts:155`, `server/http/deleteAccount.ts`), no password asked.

#### Sign in with Apple
**Not required.** Live Guideline 4.8 applies to apps using a third-party or social login; "Another login service is not required if: Your app exclusively uses your company's own account setup and sign-in systems." That is Murlan. It becomes relevant if Google/Facebook login is added. 5.1.1(v) (in-app deletion, offline play without login) is met. Source: https://developer.apple.com/app-store/review/guidelines/

If wanted anyway, it touches:
- `shared/schema.ts:17-56`: `password` nullable, unique `apple_sub`, migration.
- `server/http/routes/auth.ts:321-393`: new route verifying Apple's identity token; first sign-in needs a username and friend code. Handle the private relay address and account linking.
- `shared/httpSchemas.ts:61-130`, `server/store/userStore.ts:156-190` (password paths must tolerate none).
- `routes/auth.ts:420` change-password; `deleteAccount.ts` must revoke Apple tokens (needs a Sign in with Apple key and stored refresh token).
- iOS: `expo-apple-authentication`, `ios.usesAppleSignIn` in `app.json`; button in `AuthScreen.tsx`; `AuthContext.tsx`.
- Web: Apple Services ID, domain and return URL (needs host #1107), CSP (`server/http/cors.ts`).
- `docs/PRIVACY.md`, App Privacy answers.

### 2. Full-game checklist

| Feature | State | Note |
|---|---|---|
| Tutorial, rules | Have | `app/tutorial.tsx`, `app/rules.tsx` |
| Profile, stats, history, replay | Have | `app/profile.tsx`, `(online)/replay.tsx` |
| Avatars | Partial | jester drawn from name, no choice (`components/Avatar.tsx`); paid avatars sit under #33 |
| Leaderboards, ranked | Have | global + friends (`routes/profile.ts:39-52`) |
| Achievements, streaks | Have | `lib/achievements.ts`; only the generic framework rejected (#63) |
| Friends | Have | `(online)/friends.tsx` |
| Invites | Partial | offline friends #2412; non-friend universal link #1089 |
| Chat, emotes | Have | 8 emoji + 8 phrases; free text declined for now (#59) |
| Block, report | Partial | not from a seat during play (`STORE-LISTING.md` §7); no ticket |
| Moderation | Partial | username filter, `/admin` read-only: no ban or forced rename route (`routes/admin.ts`); who reads reports #44 |
| Matchmaking | Have | `(online)/quickmatch.tsx`, #2190 |
| Rematch, spectate, reconnect | Have | `docs/DISCONNECT-POLICY.md`, `room:spectate` |
| Notifications | Partial | invite push needs keys #32; web push #2413 |
| Settings, localisation, sound, haptics | Have | en/it/sq; native-speaker read owed (#44); music #1246, sounds #1269 deferred |
| Accessibility | Partial | #1757 done; VoiceOver walk owed (#1393) |
| Analytics | Have | anonymous daily step totals (`server/shared/usage.ts`) |
| Crash reporting | Have (partial coverage) | `POST client-errors`, signed-in; failed starts via update check |
| Legal pages | Partial | served; terms still a draft (#44) |
| Store release | Partial | kit done (#2400); #44, #27, #1107 open |
| Monetisation | Missing (owner: "not yet") | #33, #694, #60 |
| Tournaments | Missing, deferred | #58 |
| Dynamic Island | Missing, deferred | #396 |
| Game Center | Missing | never filed or decided |
| App Store rating prompt | Missing | no `expo-store-review`, no ticket found |

### 3. Real gaps, by priority

**Blocking release (all already tracked)**
1. Production host (#1107), then HTTPS, `EXPO_PUBLIC_DOMAIN`, public site.
2. Mail (#875).
3. `eas.json` submit ids, build, TestFlight on real iPhone and iPad (#27, #44).
4. Terms review, demo account, report-handling owner (#44).

**Not filed yet (candidates for tickets)**
1. Report/block from a seat at the table (Guideline 1.2 comfort).
2. Moderator action: ban or force-rename from `/admin`, plus an alert on new reports. 1.2 asks for timely response and the ability to block abusive users from the service.
3. Rating prompt after a won match.
4. Choosable avatar (owner decision).
5. Game Center (owner decision; low value with own ladder and achievements).
6. Sign in with Apple (optional convenience, not required).

**Already filed, next after release:** #2412, #2413, #32, #1089.
