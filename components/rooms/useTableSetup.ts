import { useState } from "react";
import type { PlayerSetupConfig } from "@/context/GameContext";
import { useAuth } from "@/context/AuthContext";
import { BOT_PERSONALITIES, botSeatNames, getBotPersonality, type BotPersonalityId } from "@/lib/game/botPersonalities";
import { DEFAULT_MATCH_LENGTH, modeFits, TEAMS_PLAYER_COUNT, type GameMode, type MatchLength } from "@/lib/game/gameEngine";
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

/** A bot seat is called after its personality; a person keeps the name they were given. */
function withBotNames(configs: PlayerSetupConfig[]): PlayerSetupConfig[] {
  const botSeats = configs.flatMap((p, i) => (p.type === "bot" ? [i] : []));
  const names = botSeatNames(botSeats.map((i) => getBotPersonality(configs[i].personality).id));
  const updated = [...configs];
  botSeats.forEach((seat, n) => (updated[seat] = { ...updated[seat], name: names[n] }));
  return updated;
}

/** `count` seats, those already set kept as they are: distinct opponents until the player says otherwise. */
function seated(mode: LocalMode, count: number, me: string, t: TFn, before: readonly PlayerSetupConfig[] = []): PlayerSetupConfig[] {
  return withBotNames(
    Array.from({ length: count }, (_, i): PlayerSetupConfig => {
      if (before[i]) return before[i];
      const bot = i > 0 && mode === "offline";
      return {
        name: i === 0 ? me : t("lobby.playerName", { n: i + 1 }),
        type: bot ? "bot" : "human",
        personality: bot ? BOT_PERSONALITIES[(i - 1) % BOT_PERSONALITIES.length].id : undefined,
      };
    })
  );
}

export interface TableSetup extends TableDraft {
  setCount: (count: number) => void;
  setGameMode: (mode: GameMode) => void;
  setMatchLength: (length: MatchLength) => void;
  setPersonality: (seat: number, id: BotPersonalityId) => void;
}

/** What a table on this phone is set to. Teams and the number of players follow each other, so no choice is ever locked. */
export function useTableSetup(mode: LocalMode, carried?: TableDraft): TableSetup {
  const { t } = useTranslation();
  const { user } = useAuth();
  const me = user?.username ?? t("lobby.defaultPlayerName1");
  const [draft, setDraft] = useState<TableDraft>(
    () => carried ?? { players: seated(mode, FIRST_COUNT[mode], me, t), gameMode: "free_for_all", matchLength: DEFAULT_MATCH_LENGTH }
  );

  // Seat one is the account's, and AuthContext resolves the name after first render.
  const [seatedAs, setSeatedAs] = useState(me);
  if (me !== seatedAs) {
    setSeatedAs(me);
    setDraft((now) => ({ ...now, players: now.players.map((p, i) => (i === 0 ? { ...p, name: me } : p)) }));
  }

  const atCount = (now: TableDraft, count: number) => seated(mode, count, me, t, now.players.slice(0, count));
  return {
    ...draft,
    setCount: (count) => setDraft((now) => ({ ...now, players: atCount(now, count), gameMode: modeFits(now.gameMode, count) ? now.gameMode : "free_for_all" })),
    setGameMode: (gameMode) =>
      setDraft((now) => ({ ...now, gameMode, players: modeFits(gameMode, now.players.length) ? now.players : atCount(now, TEAMS_PLAYER_COUNT) })),
    setMatchLength: (matchLength) => setDraft((now) => ({ ...now, matchLength })),
    setPersonality: (seat, id) =>
      setDraft((now) => ({ ...now, players: withBotNames(now.players.map((p, i) => (i === seat ? { ...p, personality: id } : p))) })),
  };
}
