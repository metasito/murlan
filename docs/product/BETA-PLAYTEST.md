# Beta playtest script

Four people, four devices, the deployed URL. Roughly an hour. Every line is a thing
the audit fixed that no human has watched work.

Record the result next to each line: ✅, or what happened.

## Setup
- [ ] Each player registers a new account on their own device. At least one on a phone
      browser, at least one on a laptop.
- [ ] One player registers with a mixed-case username (e.g. `MarcoRossi`), logs out, and
      logs back in typing it all lowercase.
- [ ] On a device set to Albanian or English, type something invalid at registration or
      login — a taken username, a too-short password. Does the error show in that
      language, not Italian?

## Account recovery
- [ ] One player registers, then adds an email from their profile. Does the verification
      mail arrive, and does typing its code in land on a screen that says it worked?
- [ ] That same player logs out and uses "forgot password" on their email. Type the
      emailed code into the reset form, set a new password, and log in with it.
- [ ] Ask for a reset on an address nobody registered. Does the screen say the same thing
      it says for a real one — no hint about which addresses exist?

## Alone on one device
- [ ] From the home menu, play a pass-and-play match end to end on a single device. Does
      the handoff screen hide every hand until the next player presses "Show my cards"?
- [ ] A player who has never played opens the tutorial and finishes it. Does it explain
      the exchange, and does it hand back to the menu rather than dead-ending?

## A full match, uninterrupted
- [ ] Host creates a room, the other three join by code.
- [ ] Play a whole match to the target. Between rounds, watch the card exchange happen.
- [ ] Check the scoreboard names are right — not `player_0`.
- [ ] At the end, everyone votes rematch. It starts a new match.
- [ ] Open the finished match from your profile's history and press play on the replay.
      Does the pause icon actually draw, rather than showing a blank box?

## Someone leaves mid-round
- [ ] Mid-round, one player presses Leave. Does the match end for everyone at once, won by
      whoever left at the table had the most points?
- [ ] In a new match, mid-round, one player force-quits (close the tab / kill the app) and stays
      away for over a minute.
- [ ] The other three: does the table keep playing with a bot in that seat?
- [ ] Is there a visible marker on that seat for the rest of the match — not just a banner
      that disappears?
- [ ] With the bot still holding that seat, reach the card exchange between rounds. Does
      it hand back a card on its own, without the round stalling?
- [ ] Does the match finish, and is the seat that left recorded as last place?

## Someone loses signal
- [ ] Mid-round, one player turns off wi-fi for ~20 seconds, then turns it back on.
- [ ] Do they come back into the same hand, with their own cards?
- [ ] Did the others see a "disconnected" notice, and then a "back" one?
- [ ] Do it again but stay offline for over a minute, past the grace period. What happens?

## The same account twice
- [ ] One player opens the app in a second tab while playing in the first.
- [ ] The first tab should say plainly that the account was opened elsewhere — not go
      silently dead.
- [ ] Does the first tab stop trying to reconnect, or do the two tabs fight?

## The lobby
- [ ] Two players add each other as friends. Does the online dot appear?
- [ ] One invites the other to a room. Does the banner arrive, and does tapping it work?
- [ ] Quickmatch with only one person waiting. What happens?
- [ ] All four hit quickmatch within a few seconds of each other. Do they land at the same
      table, each in their own seat, with nobody left waiting?
- [ ] In that quickmatched room, does the match deal itself a few seconds after the last seat
      is taken, with nobody needing to press start?
- [ ] Have one player fully close the app — a push is sent only to a friend with no live
      socket, so backgrounding alone still delivers the in-app banner — then invite them.
      Does a notification arrive naming the friend who invited them? (It does not show the
      room name.) Does tapping it open the join screen for that room (`/join/<CODE>`)?
- [ ] Start a room with bot-fill and one human. Does it play a full match?

## The awkward ones
- [ ] On a small phone in landscape, look at both side seats' card fans. Do they lean in
      over the felt on both sides — not spill off the edge of the screen?
- [ ] Rotate a phone to portrait mid-game. Does the table survive?
- [ ] Open the settings modal in landscape. Does the app flip to portrait behind it?
- [ ] Turn the phone's text size up to maximum and look at the table. Is anything clipped?
- [ ] Turn on the OS "reduce motion" setting and play a card.
- [ ] Still with "reduce motion" on, win a round. Does the celebration buzz once, not twice?
- [ ] Turn the volume up. Do you hear every table effect: selecting a card
      (`select`), playing one (`play`) and several (`combo`), passing (`pass`), a
      bomb (`bomb`), the deal (`deal`), your turn arriving (`turn`), the clock
      running out (`clock_running_out`), a trick starting (`trick_start`) and won
      (`trick_win`), the exchange (`exchange`), and the round won (`round_won`)
      or lost (`round_lost`)?

## What broke

| What | Who saw it | Device | What happened |
|---|---|---|---|
| | | | |
