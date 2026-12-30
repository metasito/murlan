// The replay stays out of the web first load (docs/engineering/BUNDLE.md): it is its own chunk.
import { createElement } from "react";
import { View } from "react-native";
import { PageFailed } from "@/components/PageFailed";
import { PageShell } from "@/components/PageShell";
import { LoadingBlock } from "@/components/PageState";
import { replayChunk } from "@/components/replayChunk";
import { chunk, useChunk } from "@/lib/chunk";
import { useTranslation } from "@/lib/i18n";

const replay = chunk(async () => (await replayChunk()).ReplayView);

// Not `lazy`: its boundary would take the replay's own crashes for a failed download.
export function ReplaySlot() {
  const { t } = useTranslation();
  const { loaded, failed } = useChunk(replay);

  if (loaded) return createElement(loaded);
  return (
    <PageShell title={t("replay.title")} backLabel={t("replay.back")}>
      {failed ? (
        <PageFailed title={t("replay.loadFailedTitle")} retryA11yLabel={t("replay.retryA11yLabel")} />
      ) : (
        <LoadingBlock label={t("replay.loadingA11yLabel")}>
          <View />
        </LoadingBlock>
      )}
    </PageShell>
  );
}
