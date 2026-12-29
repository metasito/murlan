// What every case in schemaVerdicts.test.ts answered under classic zod, before the client moved to zod/mini.
export const VERDICTS: Record<string, unknown> = {
  "game state: players not an array": "game state players: Invalid input: expected array, received string",
  "game state: no players": "game state players: no players",
  "game state: turn index fractional": "game state currentTurnIndex: Invalid input: expected int, received number",
  "game state: turn index a string": "game state currentTurnIndex: Invalid input: expected number, received string",
  "game state: negative pass count": "game state passCount: Too small: expected number to be >=0",
  "game state: unknown game mode": "game state gameMode: Invalid option: expected one of \"free_for_all\"|\"teams\"",
  "game state: round flag missing": "game state roundOver: Invalid input: expected boolean, received undefined",
  "game state: card suit invalid": "game state players.0.hand.0.suit: Invalid option: expected one of \"hearts\"|\"diamonds\"|\"clubs\"|\"spades\"",
  "game state: card id a number": "game state players.0.hand.0.id: Invalid input: expected string, received number",
  "game state: player type unknown": "game state players.0.type: Invalid option: expected one of \"human\"|\"bot\"",
  "game state: team unknown": "game state players.0.team: Invalid option: expected one of \"A\"|\"B\"",
  "game state: last move kind unknown": "game state lastMove: Invalid input",
  "game state: last move seat negative": "game state lastMove.seat: Too small: expected number to be >=0",
  "game state: exchange kind unknown": "game state exchangePhase.kind: Invalid discriminator value. Expected 'twoJokers' | 'open' | 'settled'",
  "game state: exchange seat missing": "game state exchangePhase.loserIdx: Invalid input: expected number, received undefined",
  "game state: start reason type unknown": "game state startReason.type: Invalid option: expected one of \"start_card\"|\"lost_round\"|\"won_no_exchange\"",
  "game state: combination type unknown": "game state lastPlayedCombination.type: Invalid option: expected one of \"single\"|\"pair\"|\"triple\"|\"straight\"|\"bomb\"|\"royal_straight\"",
  "game state: played ranks short": "game state playedRanks: a played-rank tally of other than 15 ranks",
  "game state: played ranks fractional": "game state playedRanks.0: Invalid input: expected int, received number",
  "game state: played ranks beyond the deck": "game state playedRanks: more of a rank played than the deck holds",
  "game state: a card twice": "card 4_clubs more than once",
  "game state: unknown personality": "game state players.0.personality: an unknown bot personality",
  "game state: stored with its extra field": false,
  "wire state: valid, extras kept": {
    "players": [
      {
        "id": "p0",
        "name": "a",
        "hand": [
          {
            "id": "3_spades",
            "suit": "spades",
            "rank": "3",
            "isJoker": false
          },
          {
            "id": "joker_bw",
            "suit": null,
            "rank": "joker_bw",
            "isJoker": true
          }
        ],
        "handCount": 2,
        "extra": 1
      }
    ],
    "currentTurnIndex": 0,
    "roundOver": false,
    "finishingOrder": [],
    "playedRanks": [
      0,
      1
    ],
    "openingCard": null,
    "lastPlayedCombination": null,
    "turn": "t",
    "turnRemainingMs": 1,
    "newerField": {
      "kept": true
    }
  },
  "wire state: empty object": [
    "invalid_type @players: Invalid input: expected array, received undefined",
    "invalid_type @currentTurnIndex: Invalid input: expected number, received undefined",
    "invalid_type @roundOver: Invalid input: expected boolean, received undefined",
    "invalid_type @finishingOrder: Invalid input: expected array, received undefined",
    "invalid_type @playedRanks: Invalid input: expected array, received undefined",
    "invalid_type @openingCard: Invalid input: expected string, received undefined",
    "invalid_type @lastPlayedCombination: Invalid input: expected object, received undefined",
    "invalid_type @turn: Invalid input: expected string, received undefined",
    "invalid_type @turnRemainingMs: Invalid input: expected number, received undefined"
  ],
  "wire state: null": [
    "invalid_type @: Invalid input: expected object, received null"
  ],
  "wire state: no players": [
    "too_small @players: Too small: expected array to have >=1 items"
  ],
  "wire state: hand card the deck does not hold": [
    "custom @players.0.hand.0: a card the deck does not hold"
  ],
  "wire state: opening card absent": [
    "invalid_type @openingCard: Invalid input: expected string, received undefined"
  ],
  "wire state: turn a number": [
    "invalid_type @turn: Invalid input: expected string, received number"
  ],
  "wire state: ranks not numbers": [
    "invalid_type @playedRanks.0: Invalid input: expected number, received string"
  ],
  "wire state: finishing order wrong": [
    "invalid_type @finishingOrder.0: Invalid input: expected string, received number"
  ],
  "wire state: finishing order absent": [
    "invalid_type @finishingOrder: Invalid input: expected array, received undefined"
  ],
  "round over: valid, extras kept": {
    "finishingOrder": [
      "p0"
    ],
    "scores": [
      {
        "seatIndex": 0,
        "engineId": "p0",
        "userId": null,
        "username": "a",
        "points": 1,
        "total": 1,
        "vacated": false
      }
    ],
    "matchTarget": 5,
    "matchLength": "short",
    "roundsPlayed": 1,
    "matchOver": false,
    "matchWinnerIds": [],
    "matchContinues": true,
    "isDraw": false,
    "ratingDeltas": {
      "u": 1
    },
    "ratingsAfter": {
      "u": {
        "rating": 1,
        "rounds": 1
      }
    },
    "recorded": true,
    "voided": false,
    "newer": 1
  },
  "round over: empty object": [
    "invalid_type @finishingOrder: Invalid input: expected array, received undefined",
    "invalid_type @scores: Invalid input: expected array, received undefined",
    "invalid_type @matchTarget: Invalid input: expected number, received undefined",
    "invalid_value @matchLength: Invalid option: expected one of \"match\"|\"short\"|\"single\"",
    "invalid_type @roundsPlayed: Invalid input: expected number, received undefined",
    "invalid_type @matchOver: Invalid input: expected boolean, received undefined",
    "invalid_type @matchWinnerIds: Invalid input: expected array, received undefined",
    "invalid_type @matchContinues: Invalid input: expected boolean, received undefined",
    "invalid_type @isDraw: Invalid input: expected boolean, received undefined",
    "invalid_type @ratingDeltas: Invalid input: expected record, received undefined",
    "invalid_type @ratingsAfter: Invalid input: expected record, received undefined",
    "invalid_type @recorded: Invalid input: expected boolean, received undefined",
    "invalid_type @voided: Invalid input: expected boolean, received undefined"
  ],
  "round over: match length unknown": [
    "invalid_value @matchLength: Invalid option: expected one of \"match\"|\"short\"|\"single\""
  ],
  "round over: voided absent": [
    "invalid_type @voided: Invalid input: expected boolean, received undefined"
  ],
  "round over: score line userId a number": [
    "invalid_type @scores.0.userId: Invalid input: expected string, received number"
  ],
  "round over: ratings after malformed": [
    "invalid_type @ratingsAfter.u.rating: Invalid input: expected number, received string",
    "invalid_type @ratingsAfter.u.rounds: Invalid input: expected number, received undefined"
  ],
  "round over: deltas not numbers": [
    "invalid_type @ratingDeltas.u: Invalid input: expected number, received object"
  ],
  "room state: valid": "ok",
  "room state: status unknown": [
    "invalid_value @status: Invalid option: expected one of \"waiting\"|\"in_progress\"|\"finished\""
  ],
  "room state: player seat a string": [
    "invalid_type @players.0.seatIndex: Invalid input: expected number, received string"
  ],
  "room state: players absent": [
    "invalid_type @players: Invalid input: expected array, received undefined"
  ],
  "deadline: valid without a deadline": "ok",
  "deadline: deadline a string": [
    "invalid_type @turnDeadlineMs: Invalid input: expected number, received string"
  ],
  "deadline: epoch absent": [
    "invalid_type @epoch: Invalid input: expected number, received undefined"
  ]
};
