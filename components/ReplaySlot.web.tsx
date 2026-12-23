// The replay stays out of the web first load (docs/BUNDLE.md): it is its own chunk.
import { createElement, useEffect, useState, type ComponentType } from "react";
import { reloadAppAsync } from "expo";
import { ReplayShell } from "@/components/ReplayShell";
import { ErrorBlock, LoadingBlock } from "@/components/StateBlock";
import { replayChunk } from "@/components/replayChunk";
import { useTranslation } from "@/lib/i18n";

let loaded: ComponentType | null = null;
const load = async () => {
  loaded = (await replayChunk()).ReplayView;
};

// Asked for as the app starts, once its first load has run: a tapped round finds the chunk waiting.
void load().catch(() => {});

// Not `lazy`: its boundary would take the replay's own crashes for a failed download.
export function ReplaySlot() {
  const { t } = useTranslation();
  const [phase, setPhase] = useState<"loading" | "loaded" | "failed">(loaded ? "loaded" : "loading");

  useEffect(() => {
    if (phase !== "loading") return;
    let live = true;
    const settle = (next: "loaded" | "failed") => () => {
      if (live) setPhase(next);
    };
    load().then(settle("loaded"), settle("failed"));
    return () => {
      live = false;
    };
  }, [phase]);

  if (phase === "loaded" && loaded) return createElement(loaded);
  return (
    <ReplayShell>
      {phase === "failed" ? (
        <ErrorBlock
          title={t("replay.loadFailedTitle")}
          // The whole page: after a deploy only a new one names a chunk the server still has.
          retry={{ label: t("common.retry"), a11yLabel: t("replay.retryA11yLabel"), onPress: () => void reloadAppAsync() }}
        />
      ) : (
        <LoadingBlock label={t("replay.loadingA11yLabel")} />
      )}
    </ReplayShell>
  );
}
