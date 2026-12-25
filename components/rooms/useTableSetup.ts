import { useState } from "react";
import type { PlayerSetupConfig } from "@/context/GameContext";
import { useAuth } from "@/context/AuthContext";
import { BOT_PERSONALITIES, botSeatNames, type BotPersonalityId } from "@/lib/game/botPersonalities";
import { DEFAULT_MATCH_LENGTH, modeFits, TEAMS_PLAYER_COUNT, type GameMode, type MatchLength } from "@/lib/game/gameEngine";
import { useTranslation, type TFn } from "@/lib/i18n";

/** The two ways to play that need nothing but this phone. */
export type LocalMode = "offline" | "passAndPlay";

/** A table as it has been set so far. */
export interface TableDraft {
  players: PlayerSetupConfig[];
  gameMode: GameMode;
  matchLength: MatchLength;
  /** How many sat here before they were made teams, who are four. */
  before?: number;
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

  const atCount = (now: TableDraft, count: number) => seated(mode, count, me, t, now.players);
  return {
    ...draft,
    setCount: (count) => setDraft((now) => ({ ...now, players: atCount(now, count), gameMode: modeFits(now.gameMode, count) ? now.gameMode : "free_for_all", before: undefined })),
    setGameMode: (gameMode) =>
      setDraft((now) => {
        if (gameMode === now.gameMode) return now;
        const count = now.players.length;
        return gameMode === "teams"
          ? { ...now, gameMode, before: count, players: atCount(now, TEAMS_PLAYER_COUNT) }
          : { ...now, gameMode, before: undefined, players: atCount(now, now.before ?? count) };
      }),
    setMatchLength: (matchLength) => setDraft((now) => ({ ...now, matchLength })),
    setPersonality: (seat, id) =>
      setDraft((now) => ({ ...now, players: now.players.map((p, i) => (i === seat ? botSeat(id, now.players.filter((other) => other !== p)) : p)) })),
  };
}
