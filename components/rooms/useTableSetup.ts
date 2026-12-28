import { useLayoutEffect, useRef, useState } from "react";
import type { PlayerSetupConfig } from "@/context/GameContext";
import type { QuickMode } from "@/components/rooms/quickModes";
import { useAuth } from "@/context/AuthContext";
import { BOT_PERSONALITIES, botSeatNames, type BotPersonalityId } from "@/lib/game/botPersonalities";
import { DEFAULT_MATCH_LENGTH, type GameMode, type MatchLength } from "@/lib/game/gameEngine";
import { useTranslation, type TFn } from "@/lib/i18n";

/** The two ways to play that need nothing but this phone. */
export type LocalMode = "offline" | "passAndPlay";

/** A table as it has been set so far. */
export interface TableDraft {
  players: PlayerSetupConfig[];
  gameMode: GameMode;
  matchLength: MatchLength;
}

const FIRST_COUNT: Record<LocalMode, number> = { offline: 4, passAndPlay: 2 };

/** A bot is called after its personality, by the first of those names that nobody else at the table has. */
function botSeat(personality: BotPersonalityId, others: readonly PlayerSetupConfig[]): PlayerSetupConfig {
  const names = botSeatNames(Array.from({ length: others.length + 1 }, () => personality));
  return { name: names.find((name) => others.every((other) => other.name !== name)) ?? names[0], type: "bot", personality };
}

/** `count` seats, those already set kept as they are: distinct opponents until the player says otherwise. */
function seated(mode: LocalMode, count: number, me: string, t: TFn, before: readonly PlayerSetupConfig[] = []): PlayerSetupConfig[] {
  const players = before.slice(0, count);
  for (let i = players.length; i < count; i++) {
    if (i > 0 && mode === "offline") players.push(botSeat(BOT_PERSONALITIES[(i - 1) % BOT_PERSONALITIES.length].id, players));
    else players.push({ name: i === 0 ? me : t("lobby.playerName", { n: i + 1 }), type: "human" });
  }
  return players;
}

/** A table nobody has set yet. */
export const firstTable = (mode: LocalMode, me: string, t: TFn): TableDraft => ({ players: seated(mode, FIRST_COUNT[mode], me, t), gameMode: "free_for_all", matchLength: DEFAULT_MATCH_LENGTH });

export interface TableSetup extends TableDraft {
  setTable: (table: Pick<QuickMode, "maxPlayers" | "gameMode">) => void;
  setMatchLength: (length: MatchLength) => void;
  setPersonality: (seat: number, id: BotPersonalityId) => void;
  /** Takes over a table as it was set elsewhere. */
  adopt: (table: TableDraft) => void;
}

/** What a table on this phone is set to. `onSet` hears a choice as it is made. */
export function useTableSetup(mode: LocalMode, carried?: TableDraft, onSet?: (table: TableDraft) => void): TableSetup {
  const { t } = useTranslation();
  const { user } = useAuth();
  const me = user?.username ?? t("lobby.defaultPlayerName1");
  const [draft, setDraft] = useState<TableDraft>(
    () => carried ?? firstTable(mode, me, t)
  );

  // Seat one is the account's, and AuthContext resolves the name after first render.
  if (draft.players[0].name !== me) {
    setDraft((now) => ({ ...now, players: now.players.map((p, i) => (i === 0 ? { ...p, name: me } : p)) }));
  }

  const latest = useRef(draft);
  useLayoutEffect(() => {
    latest.current = draft;
  }, [draft]);
  const choose = (next: (now: TableDraft) => TableDraft) => {
    latest.current = next(latest.current);
    setDraft(latest.current);
    onSet?.(latest.current);
  };

  return {
    ...draft,
    setTable: ({ maxPlayers, gameMode }) => choose((now) => ({ ...now, gameMode, players: seated(mode, maxPlayers, me, t, now.players) })),
    adopt: setDraft,
    setMatchLength: (matchLength) => choose((now) => ({ ...now, matchLength })),
    setPersonality: (seat, id) =>
      choose((now) => ({ ...now, players: now.players.map((p, i) => (i === seat ? botSeat(id, now.players.filter((other) => other !== p)) : p)) })),
  };
}
