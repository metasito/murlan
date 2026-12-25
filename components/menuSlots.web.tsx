// The rules, the tutorial and the settings stay out of the web first load (docs/BUNDLE.md): each is its own chunk, and so are the screens behind home together.
import { createElement, useEffect, useState, type ComponentProps, type ComponentType } from "react";
import { reloadAppAsync } from "expo";
import { useLocalSearchParams } from "expo-router";
import { AppModal } from "@/components/AppModal";
import { innerChunk, rulesChunk, settingsChunk, tutorialChunk } from "@/components/menuChunks";
import type { HomeMode } from "@/components/homeMenuModel";
import { PageShell } from "@/components/PageShell";
import { NEUTRAL_ROOM } from "@/components/roomMode";
import type { SettingsModal } from "@/components/SettingsModal";
import { ErrorBlock, LoadingBlock } from "@/components/StateBlock";
import { chunk, useChunk } from "@/lib/chunk";
import { fetchCatalogs, useTranslation } from "@/lib/i18n";
import type { TranslationKey } from "@/shared/i18n";

const settings = chunk(settingsChunk);
const inner = chunk(innerChunk);

type Asked = { mode?: string; view?: string };

function PageFailed() {
  const { t } = useTranslation();
  return (
    <ErrorBlock
      page
      title={t("common.pageFailedTitle")}
      body={t("common.pageFailedBody")}
      // The whole page: after a deploy only a new one names a chunk the server still has.
      retry={{ label: t("common.retry"), a11yLabel: t("common.retry"), onPress: () => void reloadAppAsync() }}
    />
  );
}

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
export const VerifyEmailSlot = screenSlot(async () => (await inner.load()).VerifyEmailScreen, () => "verifyEmail.title");
export const WaitingRoomSlot = screenSlot(async () => (await inner.load()).WaitingRoomScreen, () => "onlineLobby.title");
export const RulesSlot = screenSlot(rulesChunk, () => "rules.headerTitle");
export const TutorialSlot = screenSlot(tutorialChunk, () => "tutorial.headerTitle");

export function SettingsSlot(props: ComponentProps<typeof SettingsModal>) {
  const { t } = useTranslation();
  const { visible, onClose, room = NEUTRAL_ROOM } = props;
  const [loaded, setLoaded] = useState(() => settings.current());
  const [failed, setFailed] = useState(false);
  // Shut again after a failure, the next opening asks for them anew.
  if (failed && !visible) setFailed(false);
  const wanted = visible && !loaded;
  useEffect(() => {
    if (visible) fetchCatalogs();
  }, [visible]);
  useEffect(() => {
    if (!wanted) return;
    let live = true;
    settings.load().then(
      (Modal) => live && setLoaded(() => Modal),
      () => live && setFailed(true)
    );
    return () => {
      live = false;
    };
  }, [wanted]);
  if (loaded) return createElement(loaded, props);
  return (
    <AppModal visible={failed} onRequestClose={onClose} animation="none" page accessibilityLabel={t("settings.title")}>
      <PageShell title={t("settings.title")} room={room} onBack={onClose}>
        <PageFailed />
      </PageShell>
    </AppModal>
  );
}
