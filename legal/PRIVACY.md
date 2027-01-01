# Murlan — Privacy Policy

*Last updated: 2027-01-01*

Murlan is a card game. This policy describes what the app and its server collect, why, how long
it is kept, and how to have it deleted. It matches the code that runs the service as of the date
above. It is published at `/privacy` on the service's own address, the one the app connects to,
and the terms of use beside it at `/terms`; both are linked from the app's Settings and from its
sign-up form.

## Who is responsible

The developer of Murlan Royale is the controller of the personal data described here:
**Ylber Meta**, Switzerland, reachable at the address under Contact below.

## What we collect

**Your account.** Creating an account requires a username, a password, and an email address. The
password is stored only as a salted hash — we never hold the password itself. Alongside those we
store whether your email has been confirmed, the date you registered, when you were last seen
online, the figure you chose to be drawn as if you chose one, whether the tutorial has been offered to you, whether your friends may watch your matches, whether the account is an administrator of
the service, the date it was suspended if it is, and a six-character friend code generated at
signup that no feature uses yet.

**Sign in with Apple.** On an iPhone or iPad you can sign in with Apple instead, and then the account
has no password unless you set one. Apple tells us an identifier it made for you in our apps, and the
email address you chose to share, which can be one that hides your own; we never see your Apple
password, and we do not ask for your name. We store the identifier, so that you come back to the same
account, the address, and a token whose only use is asking Apple to end the link when you delete your
account.

**Email.** Your address is used for exactly two things: confirming the address is yours, and
resetting your password if you forget it. The one exception is an administrator of the service, whose
address also receives the notices of player reports, errors and bug reports described below. We send no newsletters, no marketing, and no game
notifications by email, and we never sell or share your address. While a confirmation or reset is
outstanding we hold a hashed copy of the one-time code. Using the code marks it spent; the hash
itself is deleted when it expires, which is minutes later.

**Push notifications.** If you enable them, we can tell you when a friend invites you to a game.
That is the only push we send — we do not push turn reminders or game results. In the app, your
device registers a token with the Expo push service; we store the token, your platform (iOS or
Android), and your app's language, and nothing else about your device. To register, the app also gives
Expo the token Apple or Google issued for your device and a random number it made for this
installation; an iPhone keeps that number in its keychain, which deleting the app may not clear.
In a browser, the browser subscribes with its maker's push service (Google, Mozilla, Apple or
Microsoft) and gives us an address at that service and two keys each notification is encrypted to;
we store those and your language.

**Games you are playing.** While you are at a table we store which room you are seated in, the
room itself, and the state of the round being played there — cards included — so the game survives
a disconnection or a server restart. The round is deleted when the table breaks up, and in any
case by a sweep 24 hours on, which also catches a game a restart left with nobody to end it. The
room and your seat in it go the same way, so they outlive the game by up to a day.

When the service runs on more than one server and you are connected to a different one from the
server running your table, the table's messages for you — the state of the table, including your
own hand — pass between the two through the store our servers share. Each server's messages wait
there in a queue that keeps about its newest 24,000 and drops older ones only as new ones
arrive, so a message is not deleted on delivery: it can stay for as long as that server keeps
running, longer when the service is quiet. The queue is deleted within 2 minutes of its server
stopping. While one server answers everyone, nothing passes through it.

**Social and finished-game data.** Your friends list, pending game invites, match history,
ratings, stats, and achievements are stored against your account so the game works and you can
see your own progress. Your friends can see whether you are online, when you were last seen, and
whether an invite can reach you as a notification: a yes or no, never the token or address itself.
The app also tells the server when it goes to the background, so that an invite can be sent to you
as a notification; that mark is deleted when you come back, or within 24 hours. Each finished round is also kept as a replay for 14 days so the players in
it can review it — a match of several hands leaves several replays — after which it is deleted
automatically.

**Blocks and reports.** If you block a player, we keep a record of the block until you unblock
them or either account is deleted. If you report a player, we keep the reason you chose, any words
you add, and the reported account and its username as it read at the time, so that an
administrator of the service can review the report and act on it. The
administrators are told by email only that a report is waiting, with no name and none of your words. An
administrator can replace an offensive username with a neutral one, or suspend the account:
that ends its sessions, gives up its seat, deletes its push tokens and browser subscriptions, and refuses every sign-in until
the suspension is lifted.
Player reports are deleted after 90 days, or sooner if you delete your account. A report about an
account deleted since is kept, with the username it was made against, until its 90 days are up.

**Crash and bug reports.** When the app errors — or loses its connection in a way only your
device can see — it sends us a report containing the error message, a stack trace (including
which components were on screen), your app version, platform, and the screen you were on — never
your cards or game state. Reporting requires you to be signed
in, so these reports are linked to your account. The in-app "report a bug" form sends only what
you type plus the screen you were on, your app version, platform, and language — no error message
and no stack trace. Both are kept for 90 days, then deleted automatically.

**App updates.** Each time it starts with a connection, the iPhone and Android app asks Expo, whose
service delivers our updates, whether a newer version of the game's own code is waiting. It does so
whether or not you have an account. The request carries your platform, which version you have, and a
random number the app made for this installation; after a start that failed, also up to 1,024
characters of the error message. Expo sees your IP address, as any server you connect to does. We do
not link that number to your account. Deleting the app deletes it from your device, but a device
backup you restore can bring it back. The web version does not do this.

**Usage counts.** The server counts how many times each of a few steps happens in a day, and how
many different players took it: starting the tutorial, opening the app signed in, taking a seat, a match
beginning, leaving a round part-way, an email failing to send. Only the totals are stored, never
who was in them, so nothing in them can be traced to you. To count a player once a day, the server
holds in its memory which accounts it has counted, and discards that when it counts the first step
of the next day or restarts. The totals are deleted after 90 days. We use no third-party analytics or tracking — no Google Analytics, no Sentry, no
advertising SDKs of any kind.

**Server error records.** When something fails on our server, we store what failed, where in our
code, how often, and one example. Account numbers, email addresses, network addresses and text
quoted from a request are removed from it automatically before it is stored. Beside it, where the
failure concerned one account, we keep which account it was, how often and when last, so that we can
find the cause and put right what it did to you. A record is deleted 30 days after the error last happened;
the note of your account, 30 days after it last happened to you, or as soon as you delete your account.

**Session cookie.** Signing in sets a session cookie so the server knows it's still you between
requests. It is cleared when you sign out, when you delete your account, and in any case 30 days
after it is issued. Changing your password ends your other sessions and keeps the one you changed
it from; resetting a forgotten password ends every session on the account.

**Server logs.** Like any web service, our server writes an operational log line for each
request, except that a file the app loads successfully, and a browser's preliminary permission
check, write no line. A line holds the method you used, the answer's status code and how long it took — and
nothing about you at all. Your IP address is not written, and neither are your request headers or
anything you passed in the address's query string. An address is written only when it matches one
of our own routes, and then only in that route's general form rather than as you sent it, so a
name, an account number or an invite code that appears in a link is not written; when it matches
none of them — a file the app loads, an address of ours that does not exist — no address is
written at all, only one of four fixed words of our own saying which part of the service was
asked for, so that a missing file and a stranger probing us do not read the same. A request line
names nobody, and there is nothing in it to look up, export or delete.
Your IP address still reaches the server, because a network connection cannot be made without
one, and our rate limiter counts recent requests to stop abuse. It counts against your IP address,
and for some actions against the email address or username you submitted, alone or together with
your IP address, the email address on your account, or your account itself, twice:
in a store our servers share, under a keyed hash of that value and never the value itself, deleted
when its window ends; and in the memory of the server that answered, under the value itself, swept
within twice its window. While a connection is signing in, the server also holds in memory how
many such connections your address has open. The address is never written to a log.

Other lines in the same log do name an account: any game message the server refuses, and actions
on your account such as signing in or changing your password. Those carry your account number,
and your username where the action was about it — never your email address and never the contents
of a crash report — a crash report is kept in the
database alone, where both the 90-day window and account deletion reach it; a failed email send
is logged as the reason it failed, without the address. The lines that do name an account are
held by our hosting provider under its own retention, are not covered by the deletion windows
above, and deleting your account does not remove them. Contact us at the address below if this
matters to you.

**On your own device.** The app stores some things locally, which it does not send us: your signed-in
account details, any offline single-player game in progress, the last online room you were in,
your chosen language, whether you've seen the tutorial and how far through it you got, and your
settings — sound and music volumes, haptics, reduced motion, and your chosen card back and table
felt. The installation number described under App updates is kept there too. Deleting the app removes all of it. On the web, your browser also keeps the game's own files, so that
it opens without a connection; clearing the site's data removes them.

**The age your store account tells.** In places whose law requires it, such as Texas, California and
Brazil, the iPhone and Android app asks Apple or Google which age band the store account on your
device is in. They answer with a band, such as 13 to 15, never a date of birth, and may ask you
first. We use it for one thing: if it is under 13, you cannot sign in or play online on that device,
and an account signed in there is signed out. It stays in the app's memory until the app closes: we
do not store it, send it to our server or anyone else, or use it for anything else. Elsewhere, and
on the web, the app does not ask.

## Third parties

- **Resend** delivers our verification and password-reset email. Your address and the contents of
  that message pass through Resend so it can be sent. It also delivers the email that tells our
  administrators a player report is waiting, and the one that counts new errors, crash reports and bug
  reports. Neither names anybody or quotes what you wrote.
  Resend receives nothing else about you.
- **Apple** confirms who you are when you use Sign in with Apple, so it knows that you use the game. We
  send it back only the codes and tokens it gave us. It delivers mail to an address that hides yours.
- **Expo** delivers push notifications. Your push token and the notification's text pass through
  Expo's push service, which hands them to Apple's push service on an iPhone or to Google's
  Firebase Cloud Messaging on Android to reach your device. None of them receives an email address,
  password, or game data.
  Expo also delivers app updates, and receives what App updates above lists. It handles both for
  us, as [its privacy policy](https://expo.dev/privacy) describes.
- **Your browser's push service** (Google, Mozilla, Apple or Microsoft, by the browser you use)
  delivers notifications to the web game. It receives each one encrypted, so it cannot read it, and
  sees when one is sent and to which subscription.
- **Apple's Game Center**, on an iPhone or iPad signed in to it, receives your rating once it is no
  longer provisional and the achievements you have unlocked, and shows them under your Game Center
  name as your settings there allow. It receives nothing else from us, and your Game Center identity
  never reaches our server. Only the first Murlan account that had something to send does so on that
  device, which the app remembers there. Apple keeps what was sent under its own privacy policy:
  deleting your Murlan account does not remove it.
- **Cloudflare** carries the traffic between you and our server, for us. It sees your IP address and
  everything that passes through, including your password when you sign in.
- **A storage company in the EU**, separate from our hosting provider, keeps encrypted copies of our
  database backups. It does not have the key to read them.
- **Our hosting provider** runs the server and holds the database and the server logs described
  above.

We show no advertising and offer no real-money play, so nothing here is collected for either —
neither exists in the app.

## Your data, your control

You can delete your account at any time from Settings, in the app or in the web game, or ask us to by
email: [how to delete your account](https://murlanroyale.com/delete-account/) gives the steps. It is permanent and immediate, with no
recovery period: your account, friends list, invites, seat in any room, any room you host along
with the round being played in it, match history, stats, ratings, achievements, blocks you made
and blocks against you, the player reports you made, crash and bug reports, the note of which server errors hit you, push
tokens and browser subscriptions, outstanding email codes, and sessions are all deleted in one step. If you signed in
with Apple, we also ask Apple to end the link. Your account number is
also removed from other players' match history, where the seat you sat in stays as an unnamed one,
and from any report another player made about you, which keeps the username it was made against
until its 90 days are up. Server logs are the exception, to the limited extent described
above. So are our database backups: a deleted account stays in the backups taken before it
was deleted until each is deleted, 14 days after it was made. So that restoring one does not bring your account back, we keep its number and the time
of deletion for 30 days.

One thing is anonymised rather than deleted. A replay belongs to everyone who played that hand,
so deleting yours would take the other players' copy with it. Instead your account id and your
name are erased from the replay — other players see an unnamed seat — and the play itself remains
until the replay expires 14 days after the round. A replay with no remaining players is deleted
outright.

Usage counts are not removed by deleting your account, because they do not say whose account was
involved. A server error record stays without your account on it.

You can download a copy of your data at any time, while signed in, from Settings → "Download my
data": a file holding your account details (whether Apple is linked, but never your password or Apple's token), friends and invites, any room
you host and your seats, stats, ratings, achievements, match history, the replays you played in,
push tokens and browser subscriptions, crash and bug reports, the server errors that hit you, the players you have blocked, and the player
reports you made. On a phone the app opens the file in your browser through a link that works
once and for five minutes. Other players appear in it by username only. Outstanding email codes
and download links are left out: only a hash of each is stored, which cannot be turned back into
the code. So are a block or a
report another player made against you: it is theirs, and handing it over would tell you who
blocked or reported you. If you cannot sign in, because your account is suspended or for any other
reason, write to us at the address below: we will send you the same copy, or delete the account.

## Why we are allowed to use it

This policy follows the Swiss Federal Act on Data Protection. For people in the European Economic
Area, the United Kingdom and places with similar law, the legal grounds are:

- **To provide the game you asked for** (performance of a contract): your account, email
  confirmation and password reset, games being played, friends, match history, ratings and
  achievements.
- **Your consent:** push notifications. Withdraw it at any time in your device's or browser's settings.
- **Our legitimate interest in a service that works and is not abused:** crash and bug reports,
  app updates, usage counts, server error records, server logs, rate limiting, blocks, player reports and backups.

You may ask to see, correct, delete or receive a copy of your data, to restrict or object to how it
is used, and to withdraw consent. Deleting your account and downloading your data are in Settings;
for anything else, write to the address below. You may also complain to the data protection
authority where you live, or in Switzerland to the Federal Data Protection and Information
Commissioner.

## Where your data goes

Resend, Expo and Cloudflare are companies in the United States, so the data named under Third parties is
processed there, and our hosting provider may process data outside your country. Where the law asks
for a safeguard for such a transfer, it rests on the European Commission's standard contractual
clauses or an equivalent adequacy decision.

## Children

The game itself is suitable for all ages, but the online service is not directed at children. You
must be at least 13, or older where your country's law asks
for it, to create an account. Where Apple or Google tells the app that you are under 13, it does not
let you sign in. A parent or guardian may let a younger child play on the parent's own
account and device, supervising them: please do not enter the child's name or other details. Offline play needs no account. If you believe a child under that age has created an
account, write to us and we will delete it.

## Changes to this policy

If this policy changes, the new text is published on this page and the date at the top changes with
it.

## Retention summary

| Data | Kept for |
|---|---|
| Account, friends, match history, ratings, stats, achievements | Until you delete your account |
| In-progress round | Until the match ends, and in any case 24 hours |
| Room and your seat in it | Swept once the room is more than 24 hours old |
| Game messages passed between our servers | Only while the service runs on more than one server: about the newest 24,000 per server are kept, older ones dropped as new ones arrive; all are deleted within 2 minutes of that server stopping |
| Replays | 14 days after the round |
| Crash reports, bug reports | 90 days, or until you delete your account |
| Installation number for app updates | On your device, until you delete the app; Expo keeps what it receives for as long as its privacy policy says |
| Age band from Apple or Google | In the app's memory, until the app closes |
| Usage counts | 90 days. Totals only, not linked to an account |
| Server error records | 30 days after the error last happened; that it hit your account, 30 days after it last did or until you delete your account |
| Blocks | Until the block is lifted, or either account is deleted |
| Player reports | 90 days, or until the account that made the report is deleted; a report about an account deleted since stays its 90 days |
| Rate-limit counts | Each is kept twice, against your IP address, email address, username, account or a pair of these: in the store our servers share, until its window ends, 24 hours at most, under a keyed hash of that value and never the value itself; and in that server's own memory, for up to twice its window, 48 hours at most, under the value itself |
| Email confirmation and password-reset codes | Until they expire, minutes after being sent |
| Database backups | 14 days after each is made; deleted accounts included until then |
| Number of a deleted account, and when it was deleted | 30 days after the deletion |
| Push token | Until you sign out, register a sixth device (we keep your five most recent), give the device to someone who signs in on it, delete your account, or a later notification finds the device gone |
| Browser push subscription | Until you sign out, subscribe a sixth browser (we keep your five most recent), sign in as someone else on that browser, delete your account, or a later notification finds the subscription gone |
| Session cookie | 30 days, or until you sign out or delete your account. Changing your password ends your other sessions; resetting it ends all of them |
| Server logs — the line written for each request | Nothing in it identifies you: no IP address, no headers, no query string, and no id from the address, which is written only when it matches one of our own routes and then only in that route's general form; when it matches none, one of four fixed words of ours saying which part of the service was asked for |
| Server logs — every other line (refused game messages, account actions) | Our hosting provider's retention; not removed by account deletion. Carries your account number, and your username where the action was about it — no email address, and no crash report |

## Contact

Questions about this policy, or a request for a copy of your data:
**[support@murlanroyale.com](mailto:support@murlanroyale.com)**
