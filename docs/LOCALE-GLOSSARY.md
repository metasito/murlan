# Locale glossary

The word a player reads for each term of `CONTEXT.md` § The game, one word per thing in every
locale (2026-12-01). Each catalogue is held to it by `tests/ui-rules/localeGlossary.test.ts`; the
English column is the term itself.

| Term | it | sq | Why |
|---|---|---|---|
| Round | "smazzata" | "raund" | Italian card rules split a "partita" into "smazzate" (Sisal and FITAB burraco rules); the French loan used before was also read as a trick. Albanian "dorë" is the cards held, so a round is a "raund". |
| Trick | "giro" | "xhiro" | visixplay.com's Italian Murlan rules say "giro"; Albanian "xhiro" is the same loan from Italian (FGJSSH 1980, via Wiktionary). |
| Turn | "turno" | "radhë" | visixplay.com (it); "Radha jote" was already the app's. |
| Hand | "mano" | "dorë" | The cards a seat holds, as visixplay.com uses both. |
| Match | "partita" | "ndeshje" | The unit that is won; "gioco" and "lojë" stay for the game itself. |
| Play | "giocata" | "hedhje" | One throw of cards; "lojë" meant the game too. |
| Bot | "bot" | "bot", "bot-ë", "bot-ët", "bot-ëve" | Owner, 2026-12-01: the Bot entry's _Avoid_ words stay out of every language. The Albanian plural is hyphenated as "email-in" is; "botë" is the world. |
| Team | "squadra" | "çift" | "coppia" is the pair combination in Italian. |
| Sign in, sign out | "Accedi", "Esci" | "Hyr", "Dil" | Entering a room is "Entra" and "Bashkohu", never the sign-in verb. |
| Rating | "punteggio" | "vlerësim" | Never read as points ("punti", "pikë"). |

Address is informal and gender-neutral: Italian "tu", Albanian "ti", and no adjective that agrees
with the reader or a named player: the ready-made phrases (`reactionLayer.phrase.*`) praise the play or
the game, so Italian says no "bravo". The iPhone's Home Screen is "schermata Home" and "ekrani bazë"; iOS has
no Albanian, so Albanian describes the Share button and quotes no label. Every locale sets a dash as a spaced en dash. A combination's name carries no glyph: the icon beside it is drawn by the
component (`lib/comboName.ts` `comboMark`). Not yet checked by a native speaker.
