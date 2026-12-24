// The rules, the tutorial and the settings stay out of the web first load (docs/BUNDLE.md): each is its own chunk.
import { createElement, useEffect, useRef, useState, type ComponentProps, type ComponentType } from "react";
import { reloadAppAsync } from "expo";
import { rulesChunk, settingsChunk, tutorialChunk } from "@/components/menuChunks";
import { MenuCard } from "@/components/MenuCard";
import { MenuLayout } from "@/components/MenuLayout";
import { ScreenHeader } from "@/components/ScreenHeader";
import type { SettingsModal } from "@/components/SettingsModal";
import { ErrorBlock, LoadingBlock } from "@/components/StateBlock";
import { useNotification } from "@/context/NotificationContext";
import { chunk, useChunk } from "@/lib/chunk";
import { useTranslation } from "@/lib/i18n";

const settings = chunk(settingsChunk);

// Not `lazy`: its boundary would take the screen's own crashes for a failed download.
function screenSlot(download: () => Promise<ComponentType>) {
  const screen = chunk(download);
  return function ScreenSlot() {
    const { t } = useTranslation();
    const { loaded, failed } = useChunk(screen);
    if (loaded) return createElement(loaded);
    return (
      <MenuLayout>
        <ScreenHeader title="" backLabel={t("common.back")} />
        <MenuCard>
          {failed ? (
            <ErrorBlock
              title={t("common.unknownError")}
              // The whole page: after a deploy only a new one names a chunk the server still has.
              retry={{ label: t("common.retry"), a11yLabel: t("common.retry"), onPress: () => void reloadAppAsync() }}
            />
          ) : (
            <LoadingBlock label={t("common.loading")} />
          )}
        </MenuCard>
      </MenuLayout>
    );
  };
}

export const RulesSlot = screenSlot(rulesChunk);
export const TutorialSlot = screenSlot(tutorialChunk);

export function SettingsSlot(props: ComponentProps<typeof SettingsModal>) {
  const { t } = useTranslation();
  const { showNotification } = useNotification();
  const { visible, onClose } = props;
  const [loaded, setLoaded] = useState(() => settings.current());
  const wanted = visible && !loaded;
  const missed = useRef(() => {});
  useEffect(() => {
    missed.current = () => {
      onClose();
      showNotification({ type: "game_info", title: t("common.error"), message: t("common.inlineError") });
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
  return <>{loaded && createElement(loaded, props)}</>;
}
