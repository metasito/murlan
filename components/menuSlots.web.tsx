// The rules, the tutorial and the settings stay out of the web first load (docs/BUNDLE.md): each is its own chunk, and so are the screens behind home together.
import { createElement, useEffect, useRef, useState, type ComponentProps, type ComponentType } from "react";
import { reloadAppAsync } from "expo";
import { innerChunk, rulesChunk, settingsChunk, tutorialChunk } from "@/components/menuChunks";
import { ConfirmDialog, type ConfirmRequest } from "@/components/ConfirmDialog";
import { MenuLayout } from "@/components/MenuLayout";
import { ScreenHeader } from "@/components/ScreenHeader";
import type { SettingsModal } from "@/components/SettingsModal";
import { ErrorBlock, LoadingBlock } from "@/components/StateBlock";
import { chunk, useChunk } from "@/lib/chunk";
import { useTranslation } from "@/lib/i18n";

const settings = chunk(settingsChunk);
const inner = chunk(innerChunk);

// Not `lazy`: its boundary would take the screen's own crashes for a failed download.
function screenSlot(download: () => Promise<ComponentType>) {
  const screen = chunk(download);
  return function ScreenSlot() {
    const { t } = useTranslation();
    const { loaded, failed } = useChunk(screen);
    if (loaded) return createElement(loaded);
    return (
      <MenuLayout header={<ScreenHeader title="" backLabel={t("common.back")} />}>
          {failed ? (
            <ErrorBlock
              title={t("common.unknownError")}
              // The whole page: after a deploy only a new one names a chunk the server still has.
              retry={{ label: t("common.retry"), a11yLabel: t("common.retry"), onPress: () => void reloadAppAsync() }}
            />
          ) : (
            <LoadingBlock label={t("common.loading")} />
          )}
      </MenuLayout>
    );
  };
}

export const AuthSlot = screenSlot(async () => (await inner.load()).AuthScreen);
export const FriendsSlot = screenSlot(async () => (await inner.load()).FriendsScreen);
export const FriendsLobbySlot = screenSlot(async () => (await inner.load()).FriendsLobbyScreen);
export const HistorySlot = screenSlot(async () => (await inner.load()).HistoryScreen);
export const LobbySlot = screenSlot(async () => (await inner.load()).LobbyScreen);
export const ProfileSlot = screenSlot(async () => (await inner.load()).ProfileScreen);
export const QuickmatchSlot = screenSlot(async () => (await inner.load()).QuickmatchScreen);
export const RankingSlot = screenSlot(async () => (await inner.load()).RankingScreen);
export const RecoverSlot = screenSlot(async () => (await inner.load()).RecoverScreen);
export const VerifyEmailSlot = screenSlot(async () => (await inner.load()).VerifyEmailScreen);
export const WaitingRoomSlot = screenSlot(async () => (await inner.load()).WaitingRoomScreen);
export const RulesSlot = screenSlot(rulesChunk);
export const TutorialSlot = screenSlot(tutorialChunk);

export function SettingsSlot(props: ComponentProps<typeof SettingsModal>) {
  const { t } = useTranslation();
  const { visible, onClose } = props;
  const [loaded, setLoaded] = useState(() => settings.current());
  const [failing, setFailing] = useState<ConfirmRequest | null>(null);
  const wanted = visible && !loaded;
  const missed = useRef(() => {});
  useEffect(() => {
    missed.current = () => {
      onClose();
      setFailing({
        title: t("common.error"),
        body: t("common.inlineError"),
        cancelLabel: t("common.cancel"),
        confirmLabel: t("common.retry"),
        // The whole page: after a deploy only a new one names a chunk the server still has.
        onConfirm: () => void reloadAppAsync(),
      });
    };
  });
  useEffect(() => {
    if (!wanted) return;
    let live = true;
    settings.load().then(
      (Modal) => live && setLoaded(() => Modal),
      () => live && missed.current()
    );
    return () => {
      live = false;
    };
  }, [wanted]);
  return (
    <>
      {loaded && createElement(loaded, props)}
      <ConfirmDialog request={failing} onClose={() => setFailing(null)} />
    </>
  );
}
