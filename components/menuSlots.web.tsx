// The rules and the tutorial stay out of the web first load (docs/engineering/BUNDLE.md): each is its own chunk, fetched at idle time or when opened, and so are the screens behind home together.
import { createElement, type ComponentType } from "react";
import { useLocalSearchParams } from "expo-router";
import { innerChunk, rulesChunk, tutorialChunk } from "@/components/menuChunks";
import type { HomeMode } from "@/components/homeMenuModel";
import { PageFailed } from "@/components/PageFailed";
import { PageShell } from "@/components/PageShell";
import { LoadingBlock } from "@/components/PageState";
import { chunk, useChunk } from "@/lib/chunk";
import { useTranslation } from "@/lib/i18n";
import type { TranslationKey } from "@/shared/i18n";

const inner = chunk(innerChunk);

type Asked = { mode?: string; view?: string };

// Not `lazy`: its boundary would take the screen's own crashes for a failed download.
function screenSlot(download: () => Promise<ComponentType>, titleOf: (asked: Asked) => TranslationKey, room?: HomeMode) {
  const screen = chunk(download);
  return function ScreenSlot() {
    const { t } = useTranslation();
    const asked = useLocalSearchParams<Asked>();
    const { loaded, failed } = useChunk(screen);
    if (loaded) return createElement(loaded);
    return (
      <PageShell title={t(titleOf(asked))} room={room}>
        {failed ? <PageFailed /> : <LoadingBlock label={t("common.loading")} />}
      </PageShell>
    );
  };
}

export const AuthSlot = screenSlot(async () => (await inner.load()).AuthScreen, () => "auth.tabLogin");
export const FriendsSlot = screenSlot(async () => (await inner.load()).FriendsScreen, () => "friends.title", "friends");
export const FriendsLobbySlot = screenSlot(async () => (await inner.load()).FriendsLobbyScreen, () => "onlineLobby.title", "friends");
export const HistorySlot = screenSlot(async () => (await inner.load()).HistoryScreen, () => "history.title");
export const LobbySlot = screenSlot(async () => (await inner.load()).LobbyScreen, ({ mode }) => (mode === "bot" ? "lobby.titleVsBot" : "lobby.titlePassPlay"));
export const ProfileSlot = screenSlot(async () => (await inner.load()).ProfileScreen, ({ view }) => (view ? "profile.statsTitle" : "profile.title"));
export const QuickmatchSlot = screenSlot(async () => (await inner.load()).QuickmatchScreen, () => "quickmatch.title", "online");
export const RankingSlot = screenSlot(async () => (await inner.load()).RankingScreen, () => "ladder.title");
export const RecoverSlot = screenSlot(async () => (await inner.load()).RecoverScreen, () => "recover.title");
export const SettingsSlot = screenSlot(async () => (await inner.load()).SettingsModal, () => "settings.title");
export const VerifyEmailSlot = screenSlot(async () => (await inner.load()).VerifyEmailScreen, () => "verifyEmail.enterTitle");
export const WaitingRoomSlot = screenSlot(async () => (await inner.load()).WaitingRoomScreen, () => "onlineLobby.title");
export const RulesSlot = screenSlot(rulesChunk, () => "rules.headerTitle");
export const TutorialSlot = screenSlot(tutorialChunk, () => "tutorial.headerTitle");
