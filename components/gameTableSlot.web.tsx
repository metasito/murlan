// The table stays out of the web first load: it is fetched once the opening is over, or when a game opens.
import { createElement, type ComponentProps, type ComponentType } from "react";
import type { GameTable as Table } from "@/components/GameTable";
import type { HomeMode } from "@/components/homeMenuModel";
import { PageFailed } from "@/components/PageFailed";
import { PageShell } from "@/components/PageShell";
import { LoadingBlock } from "@/components/PageState";
import { tableChunk } from "@/components/tableChunk";
import { chunk, useChunk } from "@/lib/chunk";
import { goHome } from "@/lib/goHome";
import { useTranslation, type TranslationKey } from "@/lib/i18n";

const table = chunk(tableChunk);

/** Asked for as a room opens: the room lies down into its table. */
export const fetchTable = (): void => void table.load().catch(() => {});

const TITLES: Record<HomeMode, TranslationKey> = { online: "quickmatch.title", friends: "onlineLobby.title", offline: "lobby.titleVsBot", passAndPlay: "lobby.titlePassPlay" };

/** Under `atTable` alone, which has it at hand. */
export function GameTable(props: ComponentProps<typeof Table>) {
  const { loaded } = useChunk(table);
  return <>{loaded && createElement(loaded.GameTable, props)}</>;
}

/** A game screen, once the table it draws is at hand. The whole screen waits: one that ran without its table would play the deal and the first turns unseen. With no `room` there is no match to wait with: a page loaded again at an online table starts on the offline screen, which sends the player on. */
export function atTable(Screen: ComponentType, useRoom: () => HomeMode | null): ComponentType {
  return function AtTable() {
    const { t } = useTranslation();
    const room = useRoom();
    const { loaded, failed } = useChunk(table);
    if (loaded || !room) return <Screen />;
    return (
      // Home, not the lobby under it: only home offers the way back to a seat still held.
      <PageShell title={t(TITLES[room])} room={room} onBack={goHome}>
        {failed ? <PageFailed /> : <LoadingBlock label={t("common.loading")} />}
      </PageShell>
    );
  };
}
