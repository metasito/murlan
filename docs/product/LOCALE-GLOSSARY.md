# Locale glossary

The word a player reads for each term of `CONTEXT.md` § The game, one word per thing in every
locale (2026-12-01). Each catalogue is held to it by `tests/ui-rules/localeGlossary.test.ts`; the
English column is the term itself.

| Term | it | sq | Why |
|---|---|---|---|
| Round | "smazzata" | "dorë", "duar" | Italian card rules split a "partita" into "smazzate" (Sisal and FITAB burraco rules); the French loan used before was also read as a trick. Albanian "dorë": owner, 2026-12-28. |
| Trick | "giro" | "xhiro" | visixplay.com's Italian Murlan rules say "giro"; Albanian "xhiro" is the same loan from Italian (FGJSSH 1980, via Wiktionary). |
| Turn | "turno" | "radhë" | visixplay.com (it); "Radha jote" was already the app's. |
| Hand | "mano" | "letrat e tua", "në dorë" | "Dora" alone is the round, so the cards held are "letrat e tua"; "në dorë" is only for holding ("ka 3 letra në dorë"). |
| Pass | "Passa" | "Pas", "bëj pas" | Owner, 2026-12-28. "Pas" on the key and the seat; the verb is "bëj pas", done is "bëri pas". "Kaloj" is only for handing over the device ("Kalo dhe luaj"). |
| Friends | "amici" | "shokë" | Owner, 2026-12-28. A named player is added "te shokët", never called "shok"; a request is "kërkesë" alone, since "shoqëri" is also a company. |
| Match | "partita" | "ndeshje" | The unit that is won; "gioco" and "lojë" stay for the game itself. |
| Play | "giocata" | "hedhje" | One throw of cards; "lojë" meant the game too. The verb is "luaj" (owner, 2026-12-28). |
| Bomb | "bomba" | "bombë", "bomba", "bombën", "bombe" | Owner, 2027-01-01: "katërshe" is not used. Players also name its rank, "bombë dyshash", "bombë pesash". |
| Offline | "Offline" | "U shkëput" at a seat, "Jo online" for a friend not connected | Owner, 2027-01-01: "pa lidhje" reads as nonsense. The two replacements are not yet theirs. |
| Bot | "bot" | "bot", "bot-ë", "bot-ët", "bot-ëve" | Owner, 2026-12-01: the Bot entry's _Avoid_ words stay out of every language. The Albanian plural is hyphenated as "email-in" is; "botë" is the world. |
| Team | "squadra" | "çift" | "coppia" is the pair combination in Italian. |
| Sign in, sign out | "Accedi", "Esci" | "Hyr", "Dil" | Entering a room is "Entra" and "Bashkohu", never the sign-in verb. |
| Rating | "punteggio" | "vlerësim" | Never read as points ("punti", "pikë"). |
| Ranked | "classificata" | "me renditje", "pa renditje" | "I klasifikuar" is read as "secret" or "sorted"; lichess words its own the same way ("me vlerësim"). |
| Deal | "distribuire" | "nda" | "Ndan letrat" is the dictionary's own example (fjale.al, FGJSSH). The whole deck is "të gjitha letrat". |
| Host | "host" | "hosti" | "Pritës" is the one who receives a serve or a guest. |
| Length of a name or password | "caratteri" | "karaktere" | Signal and Albanian public sites; "shenja" is a mark, and a suit's sign. |
| Report | "segnalazione" | "raportim" | "Raport" is a written report. |

Address is informal and gender-neutral: Italian "tu", Albanian "ti", and no adjective that agrees
with the reader or a named player: the ready-made phrases (`reactionLayer.phrase.*`) praise the play or
the game, so Italian says no "bravo". An Albanian name is never declined: it stands after "te",
"nga", "për" or "me", or is the subject ("Radhën e ka {{name}}", not "Radha e {{name}}"). Work under way
is "Po …" ("Po ngarkohet…"), not "Duke …"; a thing that failed to load is "X nuk u ngarkua", Italian
"X non si è caricato". The iPhone's Home Screen is "schermata Home" and "ekrani bazë"; iOS has
no Albanian, so Albanian describes the sharing and quotes no label. Every locale sets a dash as a spaced en dash. A combination's name carries no glyph: the icon beside it is drawn by the
component (`lib/comboName.ts` `comboMark`). Not yet checked by a native speaker.
