# Murlan Royale — Store Listing and Submission Answers

Questionnaire answers for App Store Connect and Google Play Console, version 1.0.0.
Every feature claim was checked against the code (`app/`, `components/`, `server/`, `lib/`); every
data answer derives from `legal/PRIVACY.md` and the code it cites. If a claim here and the code
disagree, the code wins and this file is the bug. The App Store kit, with the order to submit in, is
[`README.md`](README.md); Google Play's pages are
[`play-console.md`](play-console.md).

Facts the listing may rely on:

- Offline play needs no account (`app/index.tsx`, "Offline" and "Pass and play" modes). Online play
  (friends rooms, quick match, friends, ranking, history, achievements) needs one.
- There are three bots, each a personality with its own difficulty: Luan easy, Besnik normal, Gent hard
  (`lib/game/botPersonalities.ts`). They are three opponents, not three characters times three levels.
- Four formats: 1 vs 1, trio, four-player free-for-all, 2 vs 2 teams (rules FAQ, `rules.faq.a9`).
- 54-card deck with two Jokers; the loser passes their best card to the winner after each round.
- The only in-table communication is eight fixed emoji reactions and eight ready-made phrases, each
  read in the reader's own language (`shared/reactions.ts`, `components/ReactionLayer.tsx`). There is
  no free-text chat.
- Points are match scores, not currency. There are no chips, bets, stakes, coins, ads, in-app
  purchases or real-money play (`docs/product/BRIEF.md` §5, no payment or ad SDK in `package.json`).
  Card backs and table felts are free local preferences (`lib/cosmetics.ts`).
- Languages: English, Italian, Albanian (`locales/`).
- iPhone and iPad (`ios.supportsTablet: true`), landscape only, dark UI, bundle id / package `com.metasito.murlan`.

---

## 1. Listing copy

Albanian and Italian reuse the app's own terms (the glossary is `docs/product/LOCALE-GLOSSARY.md`):
sq "Xholi" (Joker), "letër teke / dyshe / treshe / katërshe", a straight under
the app's own name for it, "dorë" (a round), "ndeshje", "bot-ë", "Kurrizi i letrave", "Coha e tavolinës", "Arritjet", "Cilësimet"; it "Jolly"
(lower-case in running text), "Singola / Coppia / Tris / Scala / Bomba", "smazzata", "partita",
"a squadre", "Obiettivi", "Impostazioni", "Classifica". Every block addresses the reader
informally ("tu", "ti") and with no gendered adjective.

Every text is a file, measured by `npm run store:check`:

- **App Store fields, and the name and full description of both stores:** `store/metadata/<language>/`. `en-GB/` differs
  in its keywords only: Albania, Kosovo and North Macedonia are shown that listing.
- **Google Play short descriptions and release notes:** `store/play/<language>/`.
- **Albanian:** `store/sq/`. App Store Connect has no Albanian
  ([its list](https://developer.apple.com/help/app-store-connect/reference/app-information/app-store-localizations/),
  read 2026-12-29); Google Play does. `name` and `description` are Play's; `subtitle` and `promotional_text` the site's; `keywords`
  waits for the day Apple adds the language. The store name is "Murlan Royale: Beteja Letrash" here; on the phone it stays "Murlan Royale".

Notes for a native reviewer: "bot-ë", "dorë" and "Xholat" follow the app's own usage
(`locales/sq.ts`), which addresses the player as "ti" throughout, as this listing does. Have a
native speaker read them before submission.

---

## 2. Categories and age rating

### 2.1 Categories

| Store | Primary | Secondary |
|---|---|---|
| App Store | Games, with subcategories Card and Board | None. The files are `store/metadata/primary_*.txt` |
| Google Play | Game, category Card | Tags: Card, Multiplayer, Strategy (Play uses tags, not a second category) |

Do not choose Casino as a genre on either store: the game has no betting and the genre invites
gambling-policy review. The Play content-rating and the "gambling" declaration are separate from
the category.

### 2.2 Apple age-rating questionnaire

Read against [Apple's list](https://developer.apple.com/help/app-store-connect/reference/app-information/age-ratings-values-and-definitions/)
on 2026-12-30. Expected result: 13+.

| Question | Answer | Basis |
|---|---|---|
| Parental controls | No | No such feature |
| Age assurance | Yes | Apple's definition names its Declared Age Range API. Where the law requires it, the app asks Apple or Google for the age band and closes accounts and online play to a player under 13 ([ADR-0039](../docs/adr/0039-the-stores-age-signal-closes-online-play-under-13.md)). Elsewhere sign-up asks the player to confirm they are 13 or older (`locales/en.ts` `legal.agreeOnRegister`) |
| Unrestricted web access | No | The app opens no in-app browser; links go to the system |
| User-generated content | Yes (see note) | The username is the only content a player writes that others see; it is filtered, and players can report and block one another. Otherwise fixed emoji and ready-made phrases only; no free text, images or uploads |
| Social media | No | No feed, no likes, comments or shares |
| Social media disabled for under 13 | Not applicable | Follows the answer above |
| Shared location | No | The app never asks for a location |
| Messaging and chat | Yes | Eight fixed emoji reactions and eight ready-made phrases (`shared/reactions.ts`), no free text. Players do signal to one another, and the answer alone would keep 4+ |
| Advertising | No | No ad SDK |
| Cartoon or fantasy violence | None | |
| Realistic violence | None | |
| Prolonged graphic or sadistic violence | None | |
| Sexual content or nudity | None | |
| Profanity or crude humour | None | |
| Horror or fear themes | None | |
| Mature or suggestive themes | None | |
| Alcohol, tobacco, drugs | None | |
| Dating and relationships | None | |
| Medical or treatment information | None | |
| Health or wellness topics | No | |
| Guns or other weapons | None | The "bomb" is four cards of a rank; its picture is a round cartoon bomb (`assets/images/reactions`) |
| Simulated gambling | None | See 2.4 |
| Contests | Frequent | See the note on contests |
| Gambling | No | No wagering, no prizes |
| Loot boxes | No | None exist (`docs/product/BRIEF.md` §5, #694 deferred) |

Note on contests: Apple now asks this apart from gambling and defines it as "events that allow users to
compete with one another for rankings, rewards, or the achievement of personal goals". Online rounds move
a rating and a monthly ladder (`lib/game/rating.ts`), so "None" is hard to defend word for word.
"Infrequent" keeps 4+ and "Frequent" gives 13+. Decided by the owner on 2026-12-30: **Frequent**, 13+. The
ladder is always open, accounts start at 13, Google Play is answered 13 and over, and an understated rating
is a ground for rejection (Guideline 2.3.6) where an overstated one is not. The cost: a parent's Screen Time
limit below 13 blocks the app, offline play included, until the parent allows it. No country is lost.

Note on usernames: a player's chosen username is shown to other players (tables, friends,
leaderboard), so it is answered as user-generated content, and Guideline 1.2's three safeguards
exist for it:

- **Filtering.** A username carrying a slur or obscenity (English, Italian, Albanian, read through
  case, separators and leetspeak) is refused at sign-up and on rename (`shared/username.ts`
  `isOffensiveUsername`, applied by `shared/httpSchemas.ts`).
- **Reporting.** Report, under the "…" beside a player on the Friends screen
  (`components/PlayerMenu.tsx`; the same menu opens from a room's seats and the ranking), with a reason
  and optional words; a new report emails the owner, at most once an hour for one reported player
  (`server/http/reportMail.ts`), who reads it on `/admin` (`server/http/adminPage.ts`).
- **Acting on a report.** Beside it on `/admin`, the owner suspends the account (signed out
  everywhere, seat given up, every sign-in refused until restored) or resets its username to a neutral one
  (`server/http/routes/admin.ts`).
- **Blocking.** Block, under the same "…"; it ends the friendship, hides the pair from each other's
  search and friend requests, and keeps quick match from seating them at one table
  (`server/socket/friendships.ts`, `server/store/roomStore.ts`). Unblock is in the Friends
  screen's BLOCKED section.

`legal/TERMS.md` carries the zero-tolerance clause Apple asks for. Re-check the computed rating in
App Store Connect after answering "Yes".

### 2.3 Google Play content rating (IARC)

Category: Game. Answers:

| Question | Answer |
|---|---|
| Violence, blood, fear, sexuality, language, controlled substances | No to all |
| Gambling (real or simulated) | No |
| Users can interact or exchange content with each other | Yes: online tables, friend lists, fixed emoji reactions and ready-made phrases; usernames are filtered, and players can report and block one another. No free text, images or files |
| Shares the user's location with other users | No |
| Allows users to buy digital goods | No |
| Unrestricted internet access | No |

Expected rating: IARC 3+ / ESRB Everyone / PEGI 3, with the "Users Interact" interactive element
shown. Re-run the questionnaire if chat, purchases or ads are added.

### 2.4 The "simulated gambling" answer

Answer "None" on both stores. Reasoning to keep for an App Review question:

- Murlan is a shedding game of the Big Two / Tien Len family: players empty their hands by playing
  higher combinations. The outcome is decided by card play and finishing order, not by a wager.
- There is no stake of any kind. Match points (1st gets N-1 points, last gets 0) are a score race to a
  target (`docs/product/GAME-RULES.md`, `rules.faq.a8`), not money or a currency; they cannot be bought,
  won as value, transferred, or redeemed.
- The code has no chips, coins, credits, balance, bet or wager concept, and no IAP or payments
  dependency. The cosmetics (card backs, felts) are free local preferences.
- Cards, a felt table and a leaderboard are the genre, not gambling mechanics. Simulated gambling
  means casino-style play (slots, poker, roulette, blackjack) with real or virtual stakes; none is
  present.

If a future feature adds currency, bets or paid cosmetics, this answer must be revisited before
that release.

---

## 3. Apple App Privacy ("nutrition label")

Source: `legal/PRIVACY.md`. Tracking: **No** for every item. The app has no advertising SDK, no
analytics SDK, no data broker sharing, and does not link data to third-party data for advertising.
Do not include `NSUserTrackingUsageDescription` and do not show the ATT prompt. "Data used to track
you" stays empty.

Top-level answer to "Do you or your third-party partners collect data from this app?": **Yes**.

Collected data types (all "linked to the user's identity" except Product Interaction, none used for tracking):

| Apple data type | Collected | Linked to identity | Tracking | Purposes | What it is |
|---|---|---|---|---|---|
| Contact Info: Email Address | Yes | Yes | No | App Functionality | Registration email, used only to confirm the address and reset a forgotten password (Resend sends it); or the address, possibly a private relay one, that Sign in with Apple shares. Not used for marketing |
| Identifiers: User ID | Yes | Yes | No | App Functionality | Username (the screen name other players see) and the internal account id; session cookie; the identifier Sign in with Apple gives |
| Identifiers: Device ID | Yes | Yes | No | App Functionality | The Expo push token, stored with platform and app language. Also the random installation id `expo-updates` sends Expo at each start (`EAS-Client-ID`), with or without an account; and the installation id `expo-notifications` sends Expo when registering for push |
| Contacts | Yes | Yes | No | App Functionality | The friends list and blocks. Nothing is read from the phone's address book, but Apple's definition names the "social graph" |
| User Content: Gameplay Content | Yes | Yes | No | App Functionality | Rooms and seats, the round in progress (cards), match history, replays kept 14 days, ratings, stats, achievements, streaks |
| User Content: Other User Content | Yes | Yes | No | App Functionality | The words a player adds when reporting another |
| User Content: Customer Support | Yes | Yes | No | App Functionality | The in-app "report a bug" form. Apple's optional-disclosure exception does not cover it: the form does not show the account name (`components/BugForm.tsx`) |
| Diagnostics: Crash Data | Yes | Yes | No | App Functionality | Error message, stack trace, app version, platform, screen. Linked because reporting needs a signed-in session. Kept 90 days. Never cards or game state. Not Analytics: Apple puts "minimize app crashes" under App Functionality |
| Diagnostics: Other Diagnostic Data | Yes | Yes | No | App Functionality | The same reports for errors that are not crashes, such as a message the app could not read (`context/OnlineGameContext.tsx`), and the failed-start text `expo-updates` sends |
| Usage Data: Other Usage Data | Yes | Yes | No | App Functionality | When the account was last online (`users.last_seen`), shown to friends |
| Usage Data: Product Interaction | Yes | **No** | No | Analytics | Daily totals of a few steps (starting the tutorial, opening the app signed in, taking a seat, a match beginning, leaving a round part-way). No account id is stored with them. Kept 90 days |

Not collected: Health & Fitness, Financial Info, Location (precise or coarse), Sensitive Info, Browsing History, Search History, Purchases,
Advertising Data, Other Data Types, Name (the username is a handle, listed under User ID), Photos
or Videos, Audio Data, Performance Data, Phone Number, Physical Address.

Reasoning for the contentious items:

- **Push token = Device ID: declare it.** Apple defines Device ID as "the device's ID, such as the
  advertising identifier". The Expo push token is not the IDFA and not a hardware ID, but it is a
  per-installation token that identifies a device to Apple's and Google's push gateways, and it is
  stored on the server against the account. Declaring it costs nothing and understating it is the
  riskier error. If the owner prefers the narrower reading, the alternative is to omit it, because
  the token is an app-scoped identifier and not a device-wide one; this file recommends declaring.
- **Password hash.** Apple's list has no credentials type. The password is stored only as a salted
  hash and is never read back; it falls under the account data already declared (Email Address and
  User ID). Nothing further to declare.
- **Sign in with Apple.** The app asks for the email address only, so Name stays "not collected". The
  refresh token is a credential like the password: nothing further to declare.
- **IP address.** Not a type of its own on Apple's list, which says to declare it by how it is used. It is
  never logged or stored against the account; the rate limiter counts it (a keyed hash in a shared
  store, swept within 24 hours, and in server memory, swept within 48 hours). It locates nobody and
  identifies no device, so this file leaves it undeclared; do not describe it as "not processed".
- **Usage counts are not linked, and not tracking.** Our own server stores one total per step and day
  (`usage_daily`), with no account id, and never sends it to a third party or combines it with
  outside data. Which accounts were counted today is held in server memory only.
- **Server error records.** Which accounts an error hit (`error_group_users`) falls under Other Diagnostic Data,
  already declared as linked. The errors themselves (`error_groups`) are not collected from the
  app and has ids, email and network addresses removed before it is written, so they are not a label item.
- **Crash data is linked.** `PRIVACY.md` says reports are tied to the signed-in account, so the
  "linked to identity" box is ticked even though it is a diagnostic.
- **The age band is not collected.** Apple defines collecting as sending data off the device. The band Apple
  gives (ADR-0039) is read in memory on the device and never sent, so it is no label item.
- **Game Center.** On a device signed in to it, the app hands Apple the rating and the unlocked achievements,
  which are the Gameplay Content already declared, linked to the player. Nothing from Game Center reaches our server.
- **Optional data.** Everything above exists only if the user creates an account (the push token
  only if they also enable notifications), apart from the update check. A player who has no account sends only the update check; a signed-in one still sends crash reports while playing offline.
- Third parties (Resend for email, Expo for app updates and for push, which hands each notification to Apple's push
  service or Google's Firebase Cloud Messaging, the hosting provider, Cloudflare and the backup storage company) process data on our
  behalf; none uses it for its own purposes. Apple does not require a separate "shared with third
  party" declaration for processors, but the privacy policy must name them (it does).

Privacy policy URL, both stores: the public site's, in `store/metadata/*/privacy_url.txt`. The game server serves
`legal/PRIVACY.md` at `/privacy` too (`server/http/legalPages.ts`), and the terms at `/terms`; the app links
both from Settings and the sign-up form. The contact address in it is support@murlanroyale.com.

---

## 4. Google Play Data safety form

Overall answers:

| Question | Answer |
|---|---|
| Does your app collect or share any of the required user data types? | Yes (collect) |
| Is all of the user data collected by your app encrypted in transit? | **Yes** (see below) |
| Do you provide a way for users to request that their data be deleted? | **Yes** |
| Does your app share user data with third parties? | **No** (service providers are exempt, see below) |
| Committed to the Play Families Policy? | Not applicable; the app is not targeted at children |

**Encrypted in transit.** The production session cookie is `Secure`, `HttpOnly`, `SameSite=lax`
(`server/http/session.ts`: `secure: isProduction`, `proxy: isProduction`); the CORS and CSP code
rewrites allowed `https:` origins to `wss:` for the socket (`server/http/cors.ts`); the iOS app
sets `NSAllowsArbitraryLoads: false` with an exception for `localhost` only (`app.json`); Resend and
Expo push are HTTPS APIs. The host terminates TLS in front of the server (`trust proxy`). This
depends on `game.murlanroyale.com` serving HTTPS only, which the code assumes but cannot prove (`docs/operations/HOSTING.md` § Addresses).
Confirm HTTPS only and the HTTP-to-HTTPS redirect on the production machine before ticking "Yes".

**Deletion mechanism.** In-app: Settings, "Delete account" (`components/SettingsModal.tsx`, calls
`DELETE users/me`; confirmation text "All data, friends and matches will be permanently deleted.
This action is irreversible."). Deletion is immediate and permanent (`legal/PRIVACY.md` "Your data,
your control"), behind a per-session rate limit and no password prompt. Exceptions to declare in
the form's description or the policy: server logs held by the hosting provider; database
backups until they expire (at most 14 days); replays are anonymised rather
than deleted, and the account id is erased from other players' match history; a report another
player made about the account keeps the username it was made against until its 90 days are up. Because accounts can be created in-app, Google also requires a **web URL for
requesting deletion** outside the app: <https://murlanroyale.com/delete-account/>, from
`website/*/delete-account.md`. It gives the steps in the app and in the web game, and the contact address, which is
also how a suspended player, who cannot sign in, asks for deletion.
For a request sent from the account's verified address, the owner resets the password
(`scripts/database/reset-password.mjs`), signs in with it and deletes the account in the app; a suspended one is restored on `/admin` first.

**Data access.** Settings → "Download my data" (signed in) answers `GET /api/users/me/export`
(`server/http/exportAccount.ts`) as a JSON file on the web; a phone opens the same file in the
browser through `POST /api/users/me/export/link`'s single-use, five-minute download link.

**Data types.** All collected data is "Collected", not "Shared". Google calls data required when any user cannot opt out of it, so
only what a player chooses to send is *optional*. "Ephemeral" means held in memory only, so nothing stored in the database is.
Purposes use Google's wording ([its definitions](https://support.google.com/googleplay/android-developer/answer/10787469), read 2026-12-30).

| Google category | Data type | Collected | Shared | Ephemeral | Required or optional | Purposes |
|---|---|---|---|---|---|---|
| Personal info | Email address | Yes | No | No | Required for an account | Account management, App functionality |
| Personal info | User IDs (username, account id) | Yes | No | No | Required for an account | Account management, App functionality |
| Contacts | Contacts (the friends list and blocks. Nothing is read from the phone's address book, but Google's definition names "social graph information like usernames") | Yes | No | No | Required for online play | App functionality |
| App activity | App interactions (when the account was last online, shown to friends; daily totals of steps taken, with no account id) | Yes | No | No | Required for online play | App functionality, Analytics |
| App activity | Other user-generated content (bug-report text; a player report's reason and words) | Yes | No | No | Optional | App functionality |
| App activity | Other actions (gameplay: rooms, invites, the round in progress, match history, replays, ratings, achievements, streaks) | Yes | No | No | Required for online play | App functionality |
| App info and performance | Crash logs, including the failed-start error text sent with the next update check | Yes | No | No | Required: our own reports once signed in, the update check's without an account | App functionality |
| App info and performance | Diagnostics (the same reports for errors that are not crashes, such as a message the app could not read) | Yes | No | No | Required: sent once signed in | App functionality |
| Device or other IDs | Push token (Expo); the random installation id sent with each update check | Yes | No | No | Required: the update check runs without an account. The push token alone is optional | App functionality |

Not collected: Location, Financial info, Health and fitness, Messages (no chat; emoji reactions
and ready-made phrases are transient table events), Photos and videos, Audio, Files and docs, Calendar, Web
browsing. Name, Address, Phone number, Race, Political or religious beliefs, Sexual orientation
and Other personal info are not collected; the username is a handle, declared as User IDs.

**Age band.** Play Age Signals' answer is used on the device and never sent, so it is not "Collected"; Google
states its library collects nothing. Its terms allow the band for age-appropriate experiences only.

**Passwords.** Google has no credentials category. The password is stored only as a salted hash
and never read back; no separate declaration.

**Sharing with third parties: answer No.** Google's definition exempts transfers to a *service
provider* that processes data on the developer's behalf, and transfers made for legal reasons or
with the user's consent for an in-app action. Every one below is in that exemption and receives the
minimum:

- Expo push service receives the push token and the notification text only, to deliver the friend-
  invite push, and hands it to Apple's push service or, on Android, Google's Firebase Cloud
  Messaging. No email, password or game data. All are processors. Android push works only once the
  build carries FCM credentials (section 6).
- Expo's update service receives, at each start, the platform, the installed version, a random
  installation id and, after a failed start, the error text. Expo calls itself a processor of end-user
  data (<https://expo.dev/privacy-explained>, and its terms), read on 2026-12-29.
- Resend receives the email address and the verification or reset message so it can deliver it,
  and the report emails to administrators (that a report is waiting, or how many errors, crashes and bug
  reports are new; naming nobody).
  Nothing else. It is a processor.
- The hosting provider holds the database and logs as a processor.
- Cloudflare carries all traffic, and a separate storage company holds the encrypted backups. Both
  are processors.

The privacy policy names all of them. Keep the form's "shared" column empty. If
the owner prefers the most conservative reading, declare Email address and Device ID as shared with
service providers; the exemption means the answer is "No" either way.

---

## 5. Notes for App Review (Apple), also usable for Google Play review

The text is `store/metadata/review_information/notes.txt`, in the labels the English app shows. The
demo account, the contact name, phone and email go in App Store Connect's own fields, never in a file: this
repository is public.

Check before sending: the push permission claim reflects that
`registerForPush` is called from `components/screens/FriendsScreen.tsx` and `components/LanguageTrack.tsx` only, and at the table without asking. If
Apple asks about Guideline 1.2, the note under section 2.2 names where each safeguard lives.

---

## 6. Owner fills in

- Support, marketing and privacy URLs: in `store/metadata/`; the site is online.
- The production host: `game.murlanroyale.com` (`docs/operations/HOSTING.md` § Addresses).
- `legal/TERMS.md`: a legal read of the draft.
- Play's target-audience answer: 13-15, 16-17 and 18+, nothing under 13 (accounts start at 13, and
  choosing a younger bracket brings Play's Families policy). The content rating stays suitable for
  all ages.
- FCM credentials for the Android build, without which no push reaches an Android phone.
- A contact phone number for App Review and Play. The email is support@murlanroyale.com.
- Demo account credentials for App Review (section 5), created on the production server before
  submission, with email confirmed.
- Confirmation that the production host serves HTTPS only (Data safety "encrypted in transit").
- A native read-through of the Albanian and Italian texts of section 1.
- Who reads player reports on `/admin`, and how soon: Guideline 1.2 expects a report acted on
  promptly (Apple's wording has been "within 24 hours"). A new report is emailed to the administrators
  once mail is on (`server/http/reportMail.ts`).
- Version and build numbers in EAS (`eas.json`) for the first submission.

## 7. Open items and things not verified from code

- Usernames are answered as Guideline 1.2 user-generated content (section 2.2); whether Apple
  agrees is a judgement the code does not settle. The safeguards exist either way. A player can be
  reported and blocked from the Friends screen, a room's seats, the ranking and, during a match,
  the online table's settings.
- The Apple App Privacy "Device ID" classification of the Expo push token is a judgement, explained
  in section 3.
- HTTPS-only is assumed of the production machine; the code does not show it.
- Whether a Swiss developer offering the service in the EU must appoint an EU representative
  (GDPR Article 27) is not settled here; ask the lawyer who reads the texts.
- The claim that push permission is requested only from Friends and Settings is read from the call sites
  of `registerForPush`; a runtime check was not performed.
