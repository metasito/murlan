# Murlan Royale — Store Listing and Submission Answers

Text and questionnaire answers for App Store Connect and Google Play Console, version 1.0.0.
Every feature claim was checked against the code (`app/`, `components/`, `server/`, `lib/`); every
data answer derives from `docs/PRIVACY.md` and the code it cites. If a claim here and the code
disagree, the code wins and this file is the bug. Character counts are in Unicode code points
(what both stores count), measured on the final strings.

Facts the listing may rely on:

- Offline play needs no account (`app/index.tsx`, "Offline" and "Pass and play" modes). Online play
  (friends rooms, quick match, friends, ranking, history, achievements) needs one.
- Bots have three personalities and three difficulty levels (`locales/en.ts` `bot.*`).
- Four formats: 1 vs 1, trio, four-player free-for-all, 2 vs 2 teams (rules FAQ, `rules.faq.a9`).
- 54-card deck with two Jokers; the loser passes their best card to the winner after each round.
- The only in-table communication is eight fixed emoji reactions and eight ready-made phrases, each
  read in the reader's own language (`shared/reactions.ts`, `components/ReactionLayer.tsx`). There is
  no free-text chat.
- Points are match scores, not currency. There are no chips, bets, stakes, coins, ads, in-app
  purchases or real-money play (`docs/BRIEF.md` §5, no payment or ad SDK in `package.json`).
  Card backs and table felts are free local preferences (`lib/cosmetics.ts`).
- Languages: English, Italian, Albanian (`locales/`).
- iPhone only (`ios.supportsTablet: false`), dark UI, bundle id / package `com.metasito.murlan`.

---

## 1. Listing copy

Albanian and Italian reuse the app's own terms (the glossary is `docs/LOCALE-GLOSSARY.md`):
sq "Xholi" (Joker), "letër teke / dyshe / treshe / katërshe", a straight spelled out ("letra të
njëpasnjëshme", because `tests/tooling/glossaryWords.test.ts` holds its Albanian name to the
catalogues), "raund", "ndeshje", "bot-ë", "Kurrizi i letrave", "Pëlhura e tavolinës", "Arritjet", "Cilësimet"; it "Jolly"
(lower-case in running text), "Singola / Coppia / Tris / Scala / Bomba", "smazzata", "partita",
"a squadre", "Obiettivi", "Impostazioni", "Classifica". Every block addresses the reader
informally ("tu", "ti") and with no gendered adjective.

### 1.1 English (en-US / en-GB)

**App name** (13 / 30)

```
Murlan Royale
```

**iOS subtitle** (22 / 30)

```
The Albanian card game
```

**Google Play short description** (73 / 80)

```
The Albanian card game. Play offline against bots or online with friends.
```

**iOS keywords** (95 / 100)

```
cards,Albanian,Shqip,shedding,big two,tien len,multiplayer,friends,bots,offline,jokers,tutorial
```

**iOS promotional text** (137 / 170)

```
Learn Murlan in a minute, then play it your way: offline against bots that each play differently, or online at a table with your friends.
```

**What's new, 1.0.0** (121 / 4000)

```
Welcome to Murlan Royale. Learn the game in the tutorial, play offline against bots, or invite friends to a table online.
```

**Full description** (1505 / 4000)

```
Murlan is the classic Albanian card game, for two to four players. Be the first to empty your hand: play singles, pairs, triples, straights and bombs, beat what is on the table or pass, and keep your Jokers and 2s for the moment they matter.

New to Murlan?
A short interactive tutorial teaches the game in about a minute, and the rules and FAQ are always one tap away in the app.

Play your way
- Offline, with no account: face bots with three personalities and three difficulty levels, or pass the phone around the table.
- Online with friends: open a room, share the code, and play together. Fill empty seats with bots if you are short.
- Quick match: join an online table with other players.
- Four formats: 1 vs 1, three players, four players free-for-all, or 2 vs 2 in teams.

More reasons to come back
- A ranked ladder and a leaderboard, with a view of just your friends.
- Match history, with a replay of every recent round.
- Achievements and daily streaks.
- Friends, with an invite that reaches you even when the app is closed.
- Eight quick emoji reactions and eight ready-made phrases at the table, and free card backs and table felts.
- English, Italian and Albanian.

The full 54-card deck is in play, Jokers included, and after every round the loser passes their best card to the winner. It is the traditional game, with the rules written down.

There is no real-money play, no ads and no purchases. Your account is only needed for online play, and you can delete it any time in Settings.
```

### 1.2 Italiano (it)

**App name** (13 / 30)

```
Murlan Royale
```

**iOS subtitle** (26 / 30)

```
Il gioco di carte albanese
```

**Google Play short description** (78 / 80)

```
Il gioco di carte albanese. Gioca offline contro i bot o online con gli amici.
```

**iOS keywords** (92 / 100)

```
carte,albanese,Shqip,scarto,big two,tien len,multigiocatore,amici,bot,offline,jolly,tutorial
```

**iOS promotional text** (136 / 170)

```
Impara il Murlan in un minuto, poi gioca a modo tuo: offline contro bot dal carattere diverso, oppure online al tavolo con i tuoi amici.
```

**What's new, 1.0.0** (138 / 4000)

```
Ti diamo il benvenuto in Murlan Royale. Impara il gioco con il tutorial, gioca offline contro i bot o invita gli amici a un tavolo online.
```

**Full description** (1574 / 4000)

```
Il Murlan è il classico gioco di carte albanese, per due-quattro giocatori. Vince chi per primo resta senza carte: gioca singole, coppie, tris, scale e bombe, batti quello che c'è sul tavolo oppure passa, e tieni jolly e 2 per il momento giusto.

Non conosci il Murlan?
Un breve tutorial interattivo ti insegna il gioco in circa un minuto, e le regole con le domande frequenti sono sempre a un tocco nell'app.

Gioca come vuoi
- Offline, senza account: sfida bot con tre caratteri e tre livelli di difficoltà, oppure passa il telefono intorno al tavolo.
- Online con gli amici: apri una stanza, condividi il codice e giocate insieme. Se manca qualcuno, riempi i posti vuoti con i bot.
- Gioco rapido: siediti a un tavolo online con giocatori che non conosci.
- Quattro formati: 1 contro 1, tre giocatori, quattro tutti contro tutti, oppure 2 contro 2 a squadre.

Motivi per tornare
- Classifica con ranking, anche solo tra i tuoi amici.
- Lo storico, con il replay delle smazzate recenti.
- Obiettivi e serie di giorni consecutivi.
- Amici, con un invito che ti raggiunge anche ad app chiusa.
- Otto reazioni emoji e otto frasi pronte al tavolo, dorsi delle carte e panni da tavolo gratuiti.
- In inglese, italiano e albanese.

Si gioca con tutto il mazzo da 54 carte, jolly compresi, e a fine smazzata chi ha perso passa la sua carta migliore al vincitore. È il gioco della tradizione, con le regole messe nero su bianco.

Niente gioco d'azzardo, niente pubblicità e nessun acquisto. L'account serve solo per giocare online e puoi eliminarlo quando vuoi dalle Impostazioni.
```

### 1.3 Shqip (sq)

Google Play supports `sq`. App Store Connect does not offer Albanian as a store localization, so
there the Albanian text is for Google Play only (the iOS listing falls back to English, and Italian
for Italian storefronts). The keywords, subtitle and promotional text below are therefore Play-side
reference unless Apple adds the locale.

**App name** (13 / 30)

```
Murlan Royale
```

**Subtitle** (24 / 30)

```
Loja shqiptare e letrave
```

**Google Play short description** (74 / 80)

```
Loja shqiptare e letrave. Luaj offline kundër bot-ëve ose online me miqtë.
```

**Keywords** (98 / 100)

```
letra,shqip,shqiptare,lojë tradicionale,big two,tien len,shumë lojtarë,miq,bot,offline,xholi,mësim
```

**Promotional text** (141 / 170)

```
Mëso Murlanin për një minutë, pastaj luaje si të të pëlqejë: offline kundër bot-ëve me karakter të ndryshëm, ose online në tavolinë me miqtë.
```

**What's new, 1.0.0** (123 / 4000)

```
Mirë se erdhe në Murlan Royale. Mëso lojën me udhëzuesin, luaj offline kundër bot-ëve ose fto miqtë në një tavolinë online.
```

**Full description** (1562 / 4000)

```
Murlani është loja klasike shqiptare e letrave, për dy deri në katër lojtarë. Fiton ai që mbetet i pari pa letra: hidh letër teke, dyshe, treshe, letra të njëpasnjëshme dhe katërshe, mposht atë që ka tavolina ose kalo, dhe ruaj Xholat dhe dyshet për çastin e duhur.

Nuk e njeh Murlanin?
Një udhëzues i shkurtër interaktiv e mëson lojën për rreth një minutë, dhe rregullat me pyetjet e shpeshta janë gjithmonë një prekje larg në aplikacion.

Luaj si të pëlqen
- Offline, pa llogari: ndeshu me bot-ë me tri karaktere dhe tri nivele vështirësie, ose luaj me miqtë në të njëjtin telefon.
- Online me miq: hap një dhomë, ndaje kodin dhe luaj me ta. Nëse mungon dikush, plotëso vendet bosh me bot-ë.
- Lojë e shpejtë: ulu në një tavolinë online me lojtarë të tjerë.
- Katër formate: 1 kundër 1, tre lojtarë, katër lojtarë secili për vete, ose 2 kundër 2 në çifte.

Arsye për t'u kthyer
- Renditje e lojtarëve dhe tabelë klasifikimi, edhe vetëm mes miqve.
- Historiku i ndeshjeve, me përsëritje të raundeve të fundit.
- Arritje dhe seri ditore.
- Miq, me ftesë që të vjen edhe kur aplikacioni është mbyllur.
- Tetë reagime me emoji dhe tetë fraza të gatshme në tavolinë, si dhe kurriz letrash e pëlhurë tavoline falas.
- Në anglisht, italisht dhe shqip.

Luhet me gjithë pakon prej 54 letrash, Xholat përfshirë, dhe pas çdo raundi humbësi i jep fituesit letrën e tij më të mirë. Është loja e traditës, me rregullat të shkruara qartë.

Pa para të vërteta, pa reklama dhe pa blerje. Llogaria nevojitet vetëm për lojën online dhe mund ta fshish kur të duash te Cilësimet.
```

Notes for a native reviewer: "bot-ë", "raund" and "Xholat" follow the app's own usage
(`locales/sq.ts`), which addresses the player as "ti" throughout, as this listing does. Have a
native speaker read all three Albanian blocks before submission.

---

## 2. Categories and age rating

### 2.1 Categories

| Store | Primary | Secondary |
|---|---|---|
| App Store | Games, genre Card | Games, genre Board (or Strategy) |
| Google Play | Game, category Card | Tags: Card, Multiplayer, Strategy (Play uses tags, not a second category) |

Do not choose Casino as a genre on either store: the game has no betting and the genre invites
gambling-policy review. The Play content-rating and the "gambling" declaration are separate from
the category.

### 2.2 Apple age-rating questionnaire

Expected result: 4+ (under Apple's current 4+/9+/13+/16+/18+ scale). Answer each item as below.

| Question | Answer | Basis |
|---|---|---|
| Parental controls / age assurance (capabilities) | None | No such feature |
| Unrestricted web access | No | The app opens no in-app browser; links go to the system |
| User-generated content | Yes (see note) | The username is the only content a player writes that others see; it is filtered, and players can report and block one another. Otherwise fixed emoji and ready-made phrases only; no free text, images or uploads |
| Messaging and chat | No | Eight fixed emoji reactions and eight ready-made phrases only (`shared/reactions.ts`); no free-text message exists |
| Advertising | No | No ad SDK |
| In-app purchases / loot boxes | No | None exist (`docs/BRIEF.md` §5, #694 deferred) |
| Cartoon or fantasy violence | None | |
| Realistic violence | None | |
| Prolonged graphic or sadistic violence | None | |
| Sexual content or nudity | None | |
| Profanity or crude humour | None | |
| Horror or fear themes | None | |
| Mature or suggestive themes | None | |
| Alcohol, tobacco, drugs | None | |
| Medical or treatment information | None | |
| Simulated gambling | None | See 2.4 |
| Real gambling and contests | None | No wagering, no prizes |

Note on usernames: a player's chosen username is shown to other players (tables, friends,
leaderboard), so it is answered as user-generated content, and Guideline 1.2's three safeguards
exist for it:

- **Filtering.** A username carrying a slur or obscenity (English, Italian, Albanian, read through
  case, separators and leetspeak) is refused at sign-up and on rename (`shared/username.ts`
  `isOffensiveUsername`, applied by `shared/httpSchemas.ts`).
- **Reporting.** Report, under the "…" beside a player on the Friends screen
  (`components/PlayerMenu.tsx`; the same menu opens from a room's seats and the ranking), with a reason
  and optional words; the owner reads reports on
  `/admin` (`server/http/adminPage.ts`).
- **Blocking.** Block, under the same "…"; it ends the friendship, hides the pair from each other's
  search and friend requests, and keeps quick match from seating them at one table
  (`server/socket/friendships.ts`, `server/store/roomStore.ts`). Unblock is in the Friends
  screen's BLOCKED section.

`docs/TERMS.md` carries the zero-tolerance clause Apple asks for. Re-check the computed rating in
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
  target (`docs/GAME-RULES.md`, `rules.faq.a8`), not money or a currency; they cannot be bought,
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

Source: `docs/PRIVACY.md`. Tracking: **No** for every item. The app has no advertising SDK, no
analytics SDK, no data broker sharing, and does not link data to third-party data for advertising.
Do not include `NSUserTrackingUsageDescription` and do not show the ATT prompt. "Data used to track
you" stays empty.

Top-level answer to "Do you or your third-party partners collect data from this app?": **Yes**.

Collected data types (all "linked to the user's identity", none used for tracking):

| Apple data type | Collected | Linked to identity | Tracking | Purposes | What it is |
|---|---|---|---|---|---|
| Contact Info: Email Address | Yes | Yes | No | App Functionality | Registration email, used only to confirm the address and reset a forgotten password (Resend sends it). Not used for marketing |
| Identifiers: User ID | Yes | Yes | No | App Functionality | Username (the screen name other players see) and the internal account id; session cookie |
| Identifiers: Device ID | Yes | Yes | No | App Functionality | The Expo push token, stored with platform and app language so friend-invite notifications can be sent. See the reasoning below |
| User Content: Gameplay Content | Yes | Yes | No | App Functionality | Rooms and seats, the round in progress (cards), match history, replays kept 14 days, ratings, stats, achievements, streaks |
| User Content: Other User Content | Yes | Yes | No | App Functionality | Friends list and invites; the players a user has blocked; a player report (the reason chosen, the words added, the reported username); the text of an in-app bug report, unless it is declared under Customer Support below |
| User Content: Customer Support | Yes | Yes | No | App Functionality | The in-app "report a bug" form (what the user types, plus screen, app version, platform, language). Select this if you want the report text labelled as support rather than Other User Content; either, not both |
| Diagnostics: Crash Data | Yes | Yes | No | App Functionality, Analytics | Error message, stack trace, app version, platform, screen. Linked because reporting needs a signed-in session. Kept 90 days. Never cards or game state |
| Usage Data: Product Interaction | Yes | Yes | No | Analytics | Server-recorded events (entering the lobby, joining a room, starting the tutorial, first move of a match, match abandoned, connection closed, an email failing to send; `shared/events.ts`). Kept 90 days |

Not collected: Health & Fitness, Financial Info, Location (precise or coarse), Sensitive Info,
Contacts (the app never reads the address book), Browsing History, Search History, Purchases,
Advertising Data, Other Data Types, Name (the username is a handle, listed under User ID), Photos
or Videos, Audio Data, Performance Data, Other Diagnostic Data, Phone Number, Physical Address.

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
- **IP address.** Not on Apple's list as its own type. It is never written to a log and not stored
  against the account; the rate limiter counts it transiently (a keyed hash in a shared store,
  swept within 24 hours, and in server memory, swept within 48 hours). Treat as not collected for
  the label; do not describe it as "not processed".
- **Usage events versus tracking.** The events are written by our own server, linked to the account,
  never sent to a third party and never combined with outside data. That is analytics, not tracking.
- **Crash data is linked.** `PRIVACY.md` says reports are tied to the signed-in account, so the
  "linked to identity" box is ticked even though it is a diagnostic.
- **Optional data.** Everything above exists only if the user creates an account (the push token
  only if they also enable notifications). A player who has no account sends nothing; a signed-in one still sends crash reports while playing offline.
- Third parties (Resend for email, Expo for push, which hands each notification to Apple's push
  service or Google's Firebase Cloud Messaging, and the hosting provider) process data on our
  behalf; none uses it for its own purposes. Apple does not require a separate "shared with third
  party" declaration for processors, but the privacy policy must name them (it does).
- **Server error records.** The server's own error log (`server_errors`) can name an account. It is
  not collected from the app, so it is not a label item; `PRIVACY.md` discloses that deletion purges
  it by a best-effort search after the commit, with the 90-day sweep as the backstop.

Privacy policy URL, for both stores: `https://$PUBLIC_HOST/privacy`. The server serves
`docs/PRIVACY.md` there (`server/http/legalPages.ts`), and the terms at `/terms`; the app links
both from Settings and the sign-up form. The contact address in it is still the placeholder
"privacy@ (address to be filled in at publication)" and must be filled in before submission.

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
depends on the production host serving HTTPS only, which the code assumes but cannot prove; the
host is still being chosen (`docs/adr/0006-the-host-is-no-longer-replit.md`, #1107). Confirm HTTPS
only and HTTP-to-HTTPS redirect on the chosen host before ticking "Yes".

**Deletion mechanism.** In-app: Settings, "Delete account" (`components/SettingsModal.tsx`, calls
`DELETE users/me`; confirmation text "All data, friends and games will be permanently deleted.
This action is irreversible."). Deletion is immediate and permanent (`docs/PRIVACY.md` "Your data,
your control"), behind a per-session rate limit and no password prompt. Exceptions to declare in
the form's description or the policy: server logs held by the hosting provider; daily database
backups until they expire (at most 14 days, the newest always kept); replays are anonymised rather
than deleted, and the account id is erased from other players' match history; a report another
player made about the account keeps the username it was made against until its 90 days are up;
server error records are purged by a best-effort search after the deletion commits, and any it
misses age out at 90 days. Because accounts can be created in-app, Google also requires a **web URL for
requesting deletion** outside the app: `https://$PUBLIC_HOST`, the web build of the same app — sign
in, then Settings → "Delete account". The privacy policy at `https://$PUBLIC_HOST/privacy` names
the same path and the contact address.

**Data access.** Settings → "Download my data" (signed in) answers `GET /api/users/me/export`
(`server/http/exportAccount.ts`) as a JSON file on the web; a phone opens the same file in the
browser through `POST /api/users/me/export/link`'s single-use, five-minute download link.

**Data types.** All collected data is "Collected", not "Shared"; processing is "Required" for the
online service, and the app works without any of it for offline play, so mark each as *optional*
only where the form lets the user opt out of the feature (the push token); account data is required
for online play. Purposes use Google's wording.

| Google category | Data type | Collected | Shared | Ephemeral | Required or optional | Purposes |
|---|---|---|---|---|---|---|
| Personal info | Email address | Yes | No | No | Required for an account | Account management, App functionality |
| Personal info | User IDs (username, account id) | Yes | No | No | Required for an account | Account management, App functionality |
| App activity | App interactions (server-recorded usage events, match history, ratings, achievements, streaks) | Yes | No | No | Required for online play | Analytics, App functionality |
| App activity | Other user-generated content (bug-report text; a player report's reason and words) | Yes | No | No | Optional | App functionality |
| App activity | Other actions (friends list, invites, blocks, rooms, round in progress) | Yes | No | Partly (an in-progress round is deleted within 24 hours) | Required for online play | App functionality |
| App info and performance | Crash logs | Yes | No | No | Required once signed in | App functionality, Analytics |
| Device or other IDs | Push token (Expo) | Yes | No | No | Optional (only if notifications are enabled) | App functionality |

Not collected: Location, Financial info, Health and fitness, Messages (no chat; emoji reactions
and ready-made phrases are transient table events), Photos and videos, Audio, Files and docs, Calendar, Contacts, Web
browsing. Name, Address, Phone number, Race, Political or religious beliefs, Sexual orientation
and Other personal info are not collected; the username is a handle, declared as User IDs.

**Passwords.** Google has no credentials category. The password is stored only as a salted hash
and never read back; no separate declaration.

**Sharing with third parties: answer No.** Google's definition exempts transfers to a *service
provider* that processes data on the developer's behalf, and transfers made for legal reasons or
with the user's consent for an in-app action. Both vendors are in that exemption and receive the
minimum:

- Expo push service receives the push token and the notification text only, to deliver the friend-
  invite push, and hands it to Apple's push service or, on Android, Google's Firebase Cloud
  Messaging. No email, password or game data. All are processors. Android push works only once the
  build carries FCM credentials (section 6).
- Resend receives the email address and the verification or reset message so it can deliver it.
  Nothing else. It is a processor.
- The hosting provider holds the database and logs as a processor.

State these three in the privacy policy (they are) and keep the form's "shared" column empty. If
the owner prefers the most conservative reading, declare Email address and Device ID as shared with
service providers; the exemption means the answer is "No" either way.

---

## 5. Notes for App Review (Apple), also usable for Google Play review

```
Murlan is a traditional Albanian card game (Big Two / Tien Len family) for 2 to 4 players. There is
no real-money play, no betting, no ads and no in-app purchases.

To test without an account: from the home screen choose "Offline" or "Pass and play". Offline play
against bots needs no account and no network, and the interactive tutorial ("How to
play") is open to everyone.

To test online play (friends rooms, quick match, friends, ranking, match history, achievements) an
account is needed. Use the demo account provided in the credentials fields:
  Username: [OWNER FILLS IN]
  Password: [OWNER FILLS IN]
A second demo account for testing friend invites is available on request: [OWNER FILLS IN OR REMOVE].
Online play needs the Murlan server to be reachable; it is live for the duration of review.

Account deletion: Settings, "Delete account", confirm. It deletes the account and its data
immediately and permanently, with no recovery period. Settings also holds "Download my data", which
hands the player a copy of their data, and links to the privacy policy and the terms of use; the
sign-up form links both as well.

Notifications are optional and requested only from the Friends screen or Settings; the only push the
app sends is a friend's game invite.

The only communication between players is a fixed set of eight emoji reactions and eight ready-made
phrases at the table. There is no free-text chat. The only content a player writes that others see is their username, which is
checked against a filter of slurs and obscenities at sign-up and on every rename.

Report and Block: on the Friends screen, tap the "..." beside any player row (a friend, a search
result, or an incoming friend request), or tap a player in a room's seats or in the ranking, and choose Report (pick a reason, optionally add words) or
Block. Every report is reviewed, and accounts that break the terms of use may be removed. A blocked
player cannot find the blocker in search, send them friend requests or game invites, or be seated
at the same table by quick match; where the two share a table anyway, the blocker sees and hears
none of their emojis or phrases. Unblock is in the BLOCKED section of the Friends screen.

Contact for review questions: [OWNER FILLS IN: name, phone, email].
```

Check before sending: the push permission claim reflects that
`registerForPush` is called from `components/screens/FriendsScreen.tsx` and `components/SettingsModal.tsx` only. If
Apple asks about Guideline 1.2, the note under section 2.2 names where each safeguard lives.

---

## 6. Owner fills in

- Support URL (required by Apple and Play) and marketing URL (optional on Apple).
- The privacy contact address in `docs/PRIVACY.md` (it is still "privacy@ (to be filled in)",
  #44), which `https://$PUBLIC_HOST/privacy` then serves; and the production host itself (#1107).
- `docs/TERMS.md`: a legal read of the draft, and its governing law.
- The developer's legal name in `docs/PRIVACY.md`, and confirmation of the minimum age of 14 both
  documents state (the store age-target answers must agree with it).
- Mail in production (#875), so a player can confirm an address and reset a password.
- FCM credentials for the Android build, without which no push reaches an Android phone.
- Contact email and phone for App Review and Play; the developer contact email shown on Play.
- Copyright holder name for the App Store listing ("2026 <name>").
- Demo account credentials for App Review (section 5), created on the production server before
  submission, with email confirmed.
- Screenshots: iPhone only (`supportsTablet: false`), sizes 6.9-inch and 6.5-inch for App Store
  Connect; phone, plus a feature graphic (1024 x 500) and optional 7-inch/10-inch tablet
  screenshots for Google Play. Show offline play, an online table, the tutorial, the leaderboard.
  Capture each language the store lists. `app/capture.tsx` exists for this.
- App icon and Play feature graphic if they differ from `assets/images/icon.png`.
- Confirmation that the production host serves HTTPS only (Data safety "encrypted in transit").
- A native Albanian read-through of section 1.3, and a native Italian read of section 1.2.
- Who reads player reports on `/admin`, and how soon: Guideline 1.2 expects a report acted on
  promptly (Apple's wording has been "within 24 hours"), and nothing in the service pages anyone
  when one arrives.
- Version and build numbers in EAS (`eas.json`) for the first submission.

## 7. Open items and things not verified from code

- Usernames are answered as Guideline 1.2 user-generated content (section 2.2); whether Apple
  agrees is a judgement the code does not settle. The safeguards exist either way. A player can be
  reported and blocked from the Friends screen, a room's seats and the ranking, not from a seat at
  the table during play.
- The Apple App Privacy "Device ID" classification of the Expo push token is a judgement, explained
  in section 3.
- HTTPS-only on the production host is assumed, not verified: the host is undecided (#1107).
- `docs/PRIVACY.md` still has a placeholder contact address, and `docs/TERMS.md` a placeholder
  governing law; the store answers assume both are filled before submission.
- The claim that push permission is requested only from Friends and Settings is read from the call sites
  of `registerForPush`; a runtime check was not performed.
- Apple App Store Connect has no Albanian store localization as far as this file knows; confirm in
  the console before relying on section 1.3 for iOS.
