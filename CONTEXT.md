# Context

The glossary: what each term means here. A design decision goes in `docs/adr/`, a refused
consolidation in `docs/ARCHITECTURE.md` §7.

## The game

The rules themselves are `docs/GAME-RULES.md`; these are the words for them. The canonical word is English in code, docs and tickets; `docs/LOCALE-GLOSSARY.md` has each locale's.

### Scoring

**Round**:
Dealt once and played until a single seat still holds cards.
_Avoid_: manche, hand (that is the cards a seat holds), game (that is the app), deal (that is the dealing)

**Match**:
The rounds a table plays until a seat or team reaches the target; the unit that is won, drawn, rated and rematched.
_Avoid_: partita, partite, game (that is the app)

**Finishing order**:
The order seats went out in one round, first to last; a seat's place in it is its **placement**.
_Avoid_: rankings (a card has a rank)

**Placement points**:
What a placement earns: N−1 for first down to 0 for last.
_Avoid_: hand score, round score

**Target**:
The match total that ends the match; a tie on it **escalates** the target one rung up its ladder, and a tie on the last rung is a draw.

**Standings**:
Every seat's or team's running match total, best first.
_Avoid_: leaderboard (that is the rated ladder across matches)

### Play

**Trick**:
The plays that follow a lead until every other active seat passes in a row; the last player wins it and leads the next.
_Avoid_: round (that is every trick of one deal), pile (that is the cards lying on the table)

**Lead**:
The play that opens a trick, with any combination.

**Opening**:
The lead of a round with no exchange before it, which must contain the 3♠ (or, at two seats, the lowest dealt card).
_Avoid_: start card (that is the card, not the play)

**Combination**:
The shape of a play: single, pair, triple, straight, bomb or royal straight.

**Straight**:
Five or more cards of consecutive rank, suits ignored.
_Avoid_: shkallë, scale (that is a size), sequence (that is any ordering)

**Bomb**:
Four cards of one rank; beats any combination but a higher bomb or a royal straight.
_Avoid_: quadruple, poker (that is another card game), quad (that is an easing curve)

**Royal straight**:
A straight of one suit; beats any bomb.
_Avoid_: flush (that is emptying a buffer)

**Pass**:
Declining to beat the play on the table; it does not lock the seat out of the trick.

**Going out**:
Playing one's last card, which fixes the seat's placement and takes it out of the round.

**Move**:
One seat's act on the round: a play, a pass or a giveback. The engine applies one through `applyMove` and records the last as `GameState.lastMove`, counted from the deal's 0. The socket carries a move as three intents (`game:play`, `game:pass`, `game:exchange_give_card`), mapped one-to-one at `server/socket/socketGameplay.ts`; collapsing them into one event needs a `MIN_PROTOCOL_VERSION` raise (D34). Each echoes the `turn` token of the state it was made against, and the table drops one made against any other (ADR-0013).

### Between rounds

**Exchange**:
Before a round whose table has a complete finishing order to take it from, the previous round's last seat gives its highest card to the first seat, who gives back a card of their choice.
_Avoid_: swap (that is any exchange of two things), trade (that is a cost weighed against a gain)

**Giveback**:
The card the first seat returns in an exchange: ranked 3 to 10, never the card just received. A first seat holding none gives nothing, and the exchange is one-way.
_Avoid_: return card

**Two-Joker exception**:
A last seat holding both Jokers shows them and no exchange happens; the first seat leads instead.

### The table

**Table**:
The seats that stay together across matches; how long one lasts is `docs/GAME-RULES.md` §4.
_Avoid_: session (that is a login)

**Free-for-all** / **Teams**:
The two modes: every seat for itself, or two teams of two sitting opposite.

**Team**:
Two seats sitting opposite, scored on their combined placement points.
_Avoid_: pair (that is a combination), side (that is a direction)

**Bot**:
A seat the program plays, whether born one or taken over.
_Avoid_: AI, CPU (that is the processor), computer (that is the device)

**Vacated seat**:
A human's seat whose player did not return within the grace period; a bot plays it on, and it is never named the winner.
_Avoid_: dropped seat

**Abandonment**:
The last-place finish recorded against a player who left a round before it ended.
_Avoid_: forfeit, rage-quit

**Ledger**:
The one module that writes a group of a live table's fields, read-only everywhere else: `server/game/seatLedger.ts` for who holds each seat, `server/game/matchLedger.ts` for the match's totals, target, round count and votes.

**Notice**:
Anything the table tells a player in words on a plate of its own; its kinds and paint are `docs/ARCHITECTURE.md` §6. A banner over the app is not one.

## Working with this vocabulary

- **Name a domain concept with the repo's own word** — in an issue title, a test name, a
  hypothesis. A synonym for something the code already names starts a second vocabulary.
- **An _Avoid_ word with no note in brackets is retired**: `tests/tooling/glossaryWords.test.ts`
  fails on it anywhere but `locales/{it,sq}.ts`, vendored sources and verbatim quotes. A word with a note
  has a meaning elsewhere, so only review can guard it.
- **Say so when a change contradicts an ADR**, rather than quietly overriding it:

  > _Contradicts ADR-0002 (a play leaves the seat it was thrown from), but worth reopening
  > because…_
