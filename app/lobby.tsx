import React, { useState } from "react";
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
} from "react-native";
import { SectionLabel } from "@/components/SectionLabel";
import { useOrientedWindow } from "@/lib/device/orientation";
import { router, useLocalSearchParams } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { uiFeedback } from "@/lib/device/feedback";
import { ScreenHeader } from "@/components/ScreenHeader";
import Ionicons from "@expo/vector-icons/Ionicons";
import type { PlayerSetupConfig } from "@/context/GameContext";
import { ConfirmDialog, type ConfirmRequest } from "@/components/ConfirmDialog";
import { useLocalSession } from "@/context/gameHooks";
import { useAuth } from "@/context/AuthContext";
import { DEFAULT_MATCH_LENGTH, GameMode, MatchLength, modeFits, teamForSeat } from "@/lib/game/gameEngine";
import { BOT_PERSONALITIES, botSeatNames, getBotPersonality } from "@/lib/game/botPersonalities";
import { DifficultyLadder } from "@/components/DifficultyLadder";
import { Avatar, DIAMETER } from "@/components/Avatar";
import { Colors, Font, IconSize, Spacing, FontSize, TeamColor, Tracking, Type } from '@/lib/theme';
import { MENU_WIDE_MAX_W, MenuLayout } from "@/components/MenuLayout";
import { BackdropFade } from "@/components/BackdropFade";
import { MenuButton } from "@/components/MenuButton";
import { MatchLengthPicker, ModePicker, SeatCountPicker } from "@/components/lobbyPickers";
import { useTranslation } from "@/lib/i18n";
import { a11yHidden } from "@/lib/a11y";

type LobbyMode = "bot" | "local";

/** Below these the difficulty chips drop under the name rather than squeeze it. */
const NAME_MIN = 96;
const LADDER_MIN = 220;
/** From this landscape width the config column holds the three format chips as equal shares of one row. */
const FORMAT_ONE_ROW_MIN_W = 800;

interface PlayerRowProps {
  config: PlayerSetupConfig;
  team: "A" | "B" | undefined;
  onChange: (config: PlayerSetupConfig) => void;
  isYou: boolean;
  isLast: boolean;
}

function PlayerRow({ config, team, onChange, isYou, isLast }: PlayerRowProps) {
  const { t } = useTranslation();
  const isBot = config.type === "bot";

  return (
    <View style={[styles.playerRow, !isLast && styles.playerRowDivided]}>
      <Avatar name={config.name} size="lg" ring={isYou} bot={isBot} />
      <View style={styles.playerBody}>
        <View style={styles.playerInfo}>
          <Text style={styles.playerName} numberOfLines={1}>{config.name}</Text>
          {team && (
            <Text style={[styles.teamTag, { color: TeamColor[team] }]}>
              {t("lobby.team", { team })}
            </Text>
          )}
        </View>
        {isBot && (
          <View style={styles.playerLadder}>
            <DifficultyLadder
              personality={config.personality}
              onChange={(id) => onChange({ ...config, personality: id })}
              a11yName={config.name}
            />
          </View>
        )}
      </View>
    </View>
  );
}

function LockedNote({ text }: { text: string }) {
  return (
    <View style={styles.note}>
      <Ionicons name="lock-closed" size={IconSize.s} color={Colors.textMuted} {...a11yHidden()} />
      <Text style={styles.noteText}>{text}</Text>
    </View>
  );
}

const START_BAR_FALLBACK_H = 150;
const START_BAR_FADE_END = 0.4;

export default function LobbyScreen() {
  const insets = useSafeAreaInsets();
  const { t } = useTranslation();
  // A floor, not just the real inset: on a notchless device (most desktop
  // browsers) env(safe-area-inset-*) is genuinely 0, and content flush
  // against the browser's raw edge is not a safe area, it's a missing margin.
  const bottomInset = Math.max(insets.bottom, Spacing.roomy);
  const { width: windowWidth, height: windowHeight } = useOrientedWindow();
  const isLandscape = windowWidth > windowHeight;
  const formatOnOneRow = isLandscape && windowWidth >= FORMAT_ONE_ROW_MIN_W;
  const { mode } = useLocalSearchParams<{ mode: LobbyMode }>();
  const { setupGame, hasSavedGame, bootSettled } = useLocalSession();
  const [confirming, setConfirming] = useState<ConfirmRequest | null>(null);
  const { user } = useAuth();
  const myName = user?.username ?? t("lobby.defaultPlayerName1");

  const isBot = mode === "bot";

  const [playerCount, setPlayerCount] = useState(2);
  const [gameMode, setGameMode] = useState<GameMode>("free_for_all");
  const [matchLength, setMatchLength] = useState<MatchLength>(DEFAULT_MATCH_LENGTH);
  const [startBarH, setStartBarH] = useState(START_BAR_FALLBACK_H);

  /** A bot seat is called after its personality; humans keep the name they were given. */
  const withBotNames = (configs: PlayerSetupConfig[]): PlayerSetupConfig[] => {
    const botSeats = configs.flatMap((p, i) => (p.type === "bot" ? [i] : []));
    const names = botSeatNames(botSeats.map((i) => getBotPersonality(configs[i].personality).id));
    const updated = [...configs];
    botSeats.forEach((seat, n) => (updated[seat] = { ...updated[seat], name: names[n] }));
    return updated;
  };

  const buildDefaultPlayers = (count: number): PlayerSetupConfig[] =>
    withBotNames(
      Array.from({ length: count }, (_, i) => ({
        name: i === 0 ? myName : t("lobby.playerName", { n: i + 1 }),
        type: i === 0 || !isBot ? "human" : "bot",
        // Distinct opponents by default: a full table faces four different personalities.
        personality: i > 0 && isBot ? BOT_PERSONALITIES[(i - 1) % BOT_PERSONALITIES.length].id : undefined,
      }))
    );

  const [players, setPlayers] = useState<PlayerSetupConfig[]>(
    buildDefaultPlayers(2)
  );

  // Seat one is the account's, and AuthContext resolves the name after first
  // render — so the seat follows it whenever it lands or changes.
  const [seatedAs, setSeatedAs] = useState(myName);
  if (myName !== seatedAs) {
    setSeatedAs(myName);
    setPlayers((prev) => prev.map((p, i) => (i === 0 ? { ...p, name: myName } : p)));
  }

  const handleCountChange = (count: number) => {
    setPlayerCount(count);
    setPlayers(buildDefaultPlayers(count));
  };

  const handlePlayerChange = (index: number, config: PlayerSetupConfig) => {
    setPlayers((prev) => {
      const updated = [...prev];
      updated[index] = config;
      return withBotNames(updated);
    });
  };

  const startGame = () => {
    uiFeedback("success");
    setupGame(players, gameMode, matchLength);
    router.replace("/game");
  };

  const handleStart = () => {
    if (!hasSavedGame) {
      startGame();
      return;
    }
    setConfirming({
      title: t("lobby.replaceSavedTitle"),
      body: t("lobby.replaceSavedBody"),
      cancelLabel: t("common.cancel"),
      confirmLabel: t("lobby.replaceSavedConfirm"),
      destructive: true,
      onConfirm: startGame,
    });
  };

  const startButton = (
    <MenuButton
      label={t("lobby.start")}
      onPress={handleStart}
      disabled={!bootSettled}
      variant="primary"
      size={isLandscape ? "md" : "lg"}
      icon={<Ionicons name="play" size={IconSize.m} color={Colors.bg} />}
      accessibilityLabel={t("lobby.start")}
    />
  );

  const teamsLocked = !modeFits("teams", playerCount);

  const seatCountSection = (
    <View style={styles.section}>
      <SectionLabel>{t("lobby.playerCountLabel")}</SectionLabel>
      <SeatCountPicker value={playerCount} onChange={handleCountChange} mode={gameMode} />
      {gameMode === "teams" && <LockedNote text={t("room.teamsNeedFour")} />}
    </View>
  );

  const modeSection = (
    <View style={styles.section}>
      <SectionLabel>{t("lobby.modeLabel")}</SectionLabel>
      <ModePicker value={gameMode} onChange={setGameMode} seats={playerCount} />
      {teamsLocked && <LockedNote text={t("room.teamsNeedFour")} />}
    </View>
  );

  const formatSection = (
    <View style={styles.section}>
      <SectionLabel>{t("lobby.formatLabel")}</SectionLabel>
      <MatchLengthPicker value={matchLength} onChange={setMatchLength} seats={playerCount} twoColumns={!isLandscape} oneRow={formatOnOneRow} />
    </View>
  );

  const configSection = isLandscape ? (
    <>
      {formatSection}
      {modeSection}
      {seatCountSection}
    </>
  ) : (
    <>
      {seatCountSection}
      {modeSection}
      {formatSection}
    </>
  );

  const playerListSection = (
    <View style={styles.section}>
      <SectionLabel>{t("lobby.playersLabel")}</SectionLabel>
      <View>
        {players.map((p, i) => (
          <PlayerRow
            key={i}
            config={p}
            team={teamForSeat(i, players.length, gameMode)}
            isYou={i === 0}
            isLast={i === players.length - 1}
            onChange={(c) => handlePlayerChange(i, c)}
          />
        ))}
      </View>
    </View>
  );

  return (
    <MenuLayout scrollable={false} centered={false} maxWidth={isLandscape ? MENU_WIDE_MAX_W : undefined} style={{ paddingBottom: 0 }}>
      <ScreenHeader title={isBot ? t("lobby.titleVsBot") : t("lobby.titlePassPlay")} />

      {isLandscape ? (
        <View style={styles.landscapeBody}>
          <View style={styles.landscapeLeftCol} testID="lobby-left-col">
            <ScrollView contentContainerStyle={styles.landscapeLeftScroll}>
              {configSection}
            </ScrollView>
          </View>
          <View style={styles.landscapeRightCol} testID="lobby-right-col">
            <ScrollView contentContainerStyle={styles.landscapeRightScroll}>
              {playerListSection}
            </ScrollView>
            <View style={[styles.landscapeStartWrap, { paddingBottom: bottomInset + Spacing.sm }]}>
              {startButton}
            </View>
          </View>
        </View>
      ) : (
        <>
          <ScrollView contentContainerStyle={[styles.scroll, { paddingBottom: startBarH + Spacing.md }]} showsVerticalScrollIndicator={false}>
            {configSection}
            {playerListSection}
          </ScrollView>

          <View
            style={[styles.startContainer, { paddingBottom: bottomInset + Spacing.md }]}
            pointerEvents="box-none"
            onLayout={(e) => setStartBarH(Math.ceil(e.nativeEvent.layout.height))}
          >
            <BackdropFade testID="lobby-start-fade" solidFrom={START_BAR_FADE_END} style={StyleSheet.absoluteFill} />
            {startButton}
          </View>
        </>
      )}
      <ConfirmDialog request={confirming} onClose={() => setConfirming(null)} />
    </MenuLayout>
  );
}

const styles = StyleSheet.create({
  landscapeBody: { flex: 1, flexDirection: "row" },
  landscapeLeftCol: {
    width: "58%",
    borderRightWidth: 1,
    borderRightColor: Colors.border,
  },
  landscapeLeftScroll: { padding: Spacing.sm, gap: Spacing.sm },
  landscapeRightCol: { flex: 1, flexDirection: "column" },
  landscapeRightScroll: { padding: Spacing.md, gap: Spacing.md },
  landscapeStartWrap: {
    padding: Spacing.md,
    paddingTop: Spacing.sm,
    borderTopWidth: 1,
    borderTopColor: Colors.border,
  },

  scroll: {
    paddingTop: Spacing.xs,
    gap: Spacing.lg,
  },
  section: { gap: Spacing.sm },
  note: { flexDirection: "row", alignItems: "center", gap: Spacing.slim },
  noteText: { ...Type.caption, fontSize: FontSize.sm, flexShrink: 1 },
  playerRow: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: Spacing.cosy,
    paddingVertical: Spacing.cosy,
  },
  playerRowDivided: {
    borderBottomWidth: 1,
    borderBottomColor: Colors.border,
  },
  playerBody: {
    flex: 1,
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    columnGap: Spacing.cosy,
    rowGap: Spacing.sm,
  },
  playerInfo: {
    flexGrow: 1,
    flexBasis: NAME_MIN,
    minHeight: DIAMETER.lg,
    justifyContent: "center",
    gap: Spacing.xxs,
  },
  playerLadder: {
    flexGrow: 1,
    flexShrink: 1,
    flexBasis: LADDER_MIN,
    maxWidth: "100%",
  },
  playerName: {
    fontFamily: Font.rajdhaniBold,
    fontSize: FontSize.lg,
    color: Colors.text,
  },
  teamTag: {
    fontFamily: Font.interSemiBold,
    fontSize: FontSize.xs,
    letterSpacing: Tracking.title,
  },
  startContainer: {
    position: "absolute",
    bottom: 0,
    left: 0,
    right: 0,
    padding: Spacing.roomy,
    paddingTop: Spacing.xxl,
  },
});
