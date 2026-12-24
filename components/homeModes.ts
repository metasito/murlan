import type { HomeMode } from "@/components/homeMenuModel";
import type { TranslationKey } from "@/lib/i18n";

/** What the home screen calls each way to play, and the one sentence that says what it is. */
export const HOME_MODES: Record<HomeMode, { title: TranslationKey; line: TranslationKey }> = {
  online: { title: "friends.online", line: "home.modeOnlineLine" },
  friends: { title: "home.modeFriends", line: "home.modeFriendsLine" },
  offline: { title: "home.modeBots", line: "home.modeBotsLine" },
  passAndPlay: { title: "lobby.titlePassPlay", line: "home.modePassAndPlayLine" },
};
