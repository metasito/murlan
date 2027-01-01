// Every AsyncStorage key the app owns. On web, AsyncStorage is localStorage
// with the key unprefixed, so the browser suite imports these too.

export const AUTH_USER_KEY = "murlan_user";
/** Set once an account has been signed in here, whoever's it was. */
export const HAD_ACCOUNT_KEY = "@murlan_had_account";
export const LOCALE_KEY = "murlan.locale";
export const SETTINGS_KEY = "@murlan_settings";
/** The previous settings document, rotated in before each overwrite (lib/durableSlot.ts). */
export const SETTINGS_BACKUP_KEY = "@murlan_settings.bak";
export const ACTIVE_ROOM_KEY = "@murlan_active_room";
export const WAITING_ROOM_KEY = "@murlan_waiting_room";
export const WATCHED_ROOM_KEY = "@murlan_watched_room";
export const OFFLINE_SAVE_KEY = "@murlan_offline_game";
/** The previous offline save, rotated in before each overwrite (lib/durableSlot.ts). */
export const OFFLINE_SAVE_BACKUP_KEY = "@murlan_offline_game.bak";
export const TUTORIAL_SEEN_KEY = "@murlan_tutorial_seen";
export const TUTORIAL_PROGRESS_KEY = "@murlan_tutorial_progress";
export const PENDING_CRASH_REPORTS_KEY = "@murlan_pending_crash_reports";
/** Which account sends to which Game Center player (lib/device/gameCenter.ts). */
export const GAME_CENTER_SENDERS_KEY = "@murlan_game_center_senders";
export const BENCH_PROGRESS_KEY = "@murlan_bench_progress";
export const E2E_SUSPEND_BOT_KEY = "@murlan_e2e_suspend_ai";
export const E2E_REAL_EXCHANGE_KEY = "@murlan_e2e_real_exchange";
export const E2E_MATCH_RATING_KEY = "@murlan_e2e_match_rating";
export const E2E_AWAY_SUMMARY_KEY = "@murlan_e2e_away_summary";
export const E2E_OPENING_KEY = "@murlan_e2e_opening";
export const E2E_NO_FLIGHT_KEY = "@murlan_e2e_no_flight";
export const E2E_SERVICE_WORKER_KEY = "@murlan_e2e_service_worker";

/** The signed-in account's keys: `forgetSession` removes every one (tests/engine/storageKeys). */
export const ACCOUNT_KEYS = [AUTH_USER_KEY, ACTIVE_ROOM_KEY, WAITING_ROOM_KEY, WATCHED_ROOM_KEY];

/** Keys that belong to the device and outlive any account on it. */
export const DEVICE_KEYS = [
  HAD_ACCOUNT_KEY,
  LOCALE_KEY,
  SETTINGS_KEY,
  SETTINGS_BACKUP_KEY,
  OFFLINE_SAVE_KEY,
  OFFLINE_SAVE_BACKUP_KEY,
  TUTORIAL_SEEN_KEY,
  TUTORIAL_PROGRESS_KEY,
  PENDING_CRASH_REPORTS_KEY,
  GAME_CENTER_SENDERS_KEY,
  BENCH_PROGRESS_KEY,
  E2E_SUSPEND_BOT_KEY,
  E2E_REAL_EXCHANGE_KEY,
  E2E_MATCH_RATING_KEY,
  E2E_AWAY_SUMMARY_KEY,
  E2E_OPENING_KEY,
  E2E_NO_FLIGHT_KEY,
  E2E_SERVICE_WORKER_KEY,
];
