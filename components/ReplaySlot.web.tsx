// The replay stays out of the web first load (docs/BUNDLE.md): it is its own chunk.
import { createElement } from "react";
import { View } from "react-native";
import { reloadAppAsync } from "expo";
import { PageShell } from "@/components/PageShell";
import { ErrorBlock, LoadingBlock } from "@/components/StateBlock";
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
        <ErrorBlock
          page
          title={t("replay.loadFailedTitle")}
          body={t("common.pageFailedBody")}
          // The whole page: after a deploy only a new one names a chunk the server still has.
          retry={{ label: t("common.retry"), a11yLabel: t("replay.retryA11yLabel"), onPress: () => void reloadAppAsync() }}
        />
      ) : (
        <LoadingBlock label={t("replay.loadingA11yLabel")}>
          <View />
        </LoadingBlock>
      )}
    </PageShell>
  );
}
