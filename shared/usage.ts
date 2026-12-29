// The steps counted per day, as a closed set: a table that accepts any string stops adding up.
//
// Account creation and a finished game are absent because they are already derivable
// (`users.created_at`, `round_history`), and a second source of truth drifts from the first.
export const USAGE_NAMES = [
  /** Once per account, ever. */
  "tutorial.started",
  /** A socket opened, which is what reaching the online area does. */
  "lobby.entered",
  /** A seat taken: created, joined or matched. */
  "room.joined",
  /** The match's first card was played, counted for every person seated at it. */
  "game.firstMoveMade",
  /** A seat given to a bot while its player still held cards; a dropped connection that came back is not one. */
  "game.abandoned",
  /** No RESEND_API_KEY or MAIL_FROM_ADDRESS. */
  "mail.sendFailed.unconfigured",
  /** The provider answered with an error. */
  "mail.sendFailed.rejected",
  /** The request never completed. */
  "mail.sendFailed.network_error",
] as const;

export type UsageName = (typeof USAGE_NAMES)[number];
