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
import { ScreenHeader } from "@/components/ScreenHeader";
import Ionicons from "@expo/vector-icons/Ionicons";
import type { PlayerSetupConfig } from "@/context/GameContext";
import { ConfirmDialog, type ConfirmRequest } from "@/components/ConfirmDialog";
import { useLocalSession } from "@/context/gameHooks";
import { useAuth } from "@/context/AuthContext";
import { DEFAULT_MATCH_LENGTH, GameMode, MatchLength, modeFits, teamForSeat } from "@/lib/game/gameEngine";
import { BOT_PERSONALITIES, botSeatNames, difficultyLabelKey, getBotPersonality } from "@/lib/game/botPersonalities";
import { DifficultyLadder, DifficultyMarks } from "@/components/DifficultyLadder";
import { Panel } from "@/components/Panel";
import { SeatStage, type StageSeat } from "@/components/SeatStage";
import { Colors, Font, IconSize, PANEL_REACH, Spacing, FontSize } from "@/lib/theme";
import { MenuLayout } from "@/components/MenuLayout";
import { BackdropFade } from "@/components/BackdropFade";
import { MenuButton } from "@/components/MenuButton";
import { SettingLabel } from "@/components/SettingLabel";
import { matchLengthDetail, MatchLengthPicker, ModePicker, SeatCountPicker } from "@/components/lobbyPickers";
import { useTranslation } from "@/lib/i18n";

type LobbyMode = "bot" | "local";

/** From this landscape width the config column holds the three format chips as equal shares of one row. */
const FORMAT_ONE_ROW_MIN_W = 640;

/** Under this height a window lying down holds every setting only at their smallest. */
const SHORT_WINDOW = 500;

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
  const isShort = isLandscape && windowHeight < SHORT_WINDOW;
  const formatOnOneRow = isLandscape && windowWidth >= FORMAT_ONE_ROW_MIN_W;
  const ladderHasRoom = !isLandscape || formatOnOneRow;
  const { mode } = useLocalSearchParams<{ mode: LobbyMode }>();
  const { setupGame, hasSavedGame, bootSettled } = useLocalSession();
  const [confirming, setConfirming] = useState<ConfirmRequest | null>(null);
  const { user } = useAuth();
  const myName = user?.username ?? t("lobby.defaultPlayerName1");

  const isBot = mode === "bot";
  const room = isBot ? "offline" : "passAndPlay";

  const [playerCount, setPlayerCount] = useState(2);
  const [gameMode, setGameMode] = useState<GameMode>("free_for_all");
  const [matchLength, setMatchLength] = useState<MatchLength>(DEFAULT_MATCH_LENGTH);
  /** The bot whose strength is being set. */
  const [askedSeat, setAskedSeat] = useState(1);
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
      haptic={hasSavedGame ? "light" : "success"}
      disabled={!bootSettled}
      variant="primary"
      size={isShort ? "sm" : "lg"}
      icon={<Ionicons name="play" size={IconSize.m} color={Colors.actionInk} />}
      accessibilityLabel={t("lobby.start")}
    />
  );

  const teamsLocked = !modeFits("teams", playerCount);

  const seatCountSection = (
    <View style={styles.section}>
      <SettingLabel locked note={gameMode === "teams" ? t("room.teamsNeedFour") : undefined}>{t("lobby.playerCountLabel")}</SettingLabel>
      <SeatCountPicker value={playerCount} onChange={handleCountChange} mode={gameMode} compact={isShort} />
    </View>
  );

  const modeSection = (
    <View style={styles.section}>
      <SettingLabel locked note={teamsLocked ? t("room.teamsNeedFour") : undefined}>{t("lobby.modeLabel")}</SettingLabel>
      <ModePicker value={gameMode} onChange={setGameMode} seats={playerCount} compact={isShort} />
    </View>
  );

  const formatSection = (
    <View style={styles.section}>
      <SettingLabel note={formatOnOneRow ? matchLengthDetail(matchLength, playerCount, t) : undefined}>{t("lobby.formatLabel")}</SettingLabel>
      <MatchLengthPicker value={matchLength} onChange={setMatchLength} seats={playerCount} twoColumns={!formatOnOneRow} oneRow={formatOnOneRow} />
    </View>
  );

  const configSection = (
    <>
      {seatCountSection}
      {modeSection}
      {formatSection}
    </>
  );

  // Seat one is the player's own, so a table of bots always has one to ask about.
  const asked = Math.min(askedSeat, players.length - 1);
  const askedBot = isBot ? players[asked] : undefined;
  const playersSection = (
    <View style={styles.section}>
      <SectionLabel style={styles.stageLabel}>{t("lobby.playersLabel")}</SectionLabel>
      <SeatStage
        seats={players.map((p, i): StageSeat => {
          const bot = p.type === "bot" ? getBotPersonality(p.personality) : undefined;
          return {
            key: `${i}:${bot ? p.name : ""}`,
            player: p.name,
            words: p.name,
            lit: i === asked && !!bot,
            team: teamForSeat(i, players.length, gameMode),
            mark: bot && <DifficultyMarks difficulty={bot.difficulty} active={false} />,
            note: bot && t(difficultyLabelKey(bot.difficulty)),
            pick: bot && { chosen: i === asked, onPress: () => setAskedSeat(i) },
          };
        })}
      />
      {askedBot && (
        <Panel style={styles.asked}>
          {ladderHasRoom && <Text style={styles.askedName} numberOfLines={1}>{askedBot.name}</Text>}
          <View style={styles.askedLadder}>
            <DifficultyLadder
              personality={askedBot.personality}
              onChange={(id) => handlePlayerChange(asked, { ...askedBot, personality: id })}
              a11yName={askedBot.name}
            />
          </View>
        </Panel>
      )}
    </View>
  );

  return (
    <MenuLayout scrollable={false} centered={false} style={{ paddingBottom: 0 }} room={room}>
      <ScreenHeader object={room} title={isBot ? t("lobby.titleVsBot") : t("lobby.titlePassPlay")} />

      {isLandscape ? (
        <View style={styles.landscapeBody}>
          <View style={styles.landscapeLeftCol} testID="lobby-left-col">
            <ScrollView style={styles.landscapeLeftScroller} contentContainerStyle={styles.landscapeLeftScroll} showsVerticalScrollIndicator={false}>
              {configSection}
            </ScrollView>
            <View style={{ paddingBottom: bottomInset }}>{startButton}</View>
          </View>
          <View style={styles.landscapeRightCol} testID="lobby-right-col">
            <ScrollView style={styles.landscapeRightScroller} contentContainerStyle={styles.landscapeRightScroll} showsVerticalScrollIndicator={false}>
              {playersSection}
            </ScrollView>
          </View>
        </View>
      ) : (
        <>
          <ScrollView contentContainerStyle={[styles.scroll, { paddingBottom: startBarH + Spacing.md }]} showsVerticalScrollIndicator={false}>
            {configSection}
            {playersSection}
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
  landscapeBody: { flex: 1, flexDirection: "row", gap: Spacing.lg },
  landscapeLeftCol: { width: "48%", justifyContent: "center" },
  landscapeLeftScroller: { flexGrow: 0, flexShrink: 1 },
  landscapeRightScroller: { marginHorizontal: -PANEL_REACH },
  landscapeLeftScroll: { gap: Spacing.snug, paddingBottom: Spacing.sm },
  landscapeRightCol: { flex: 1 },
  landscapeRightScroll: { flexGrow: 1, justifyContent: "center", paddingHorizontal: PANEL_REACH, paddingBottom: Spacing.roomy },

  scroll: {
    paddingTop: Spacing.xs,
    gap: Spacing.lg,
  },
  section: { gap: Spacing.slim },
  stageLabel: { textAlign: "center" },
  asked: { flexDirection: "row", alignItems: "center", gap: Spacing.md, padding: Spacing.snug, paddingLeft: Spacing.md, marginTop: Spacing.sm },
  askedName: { fontFamily: Font.title, fontSize: FontSize.md, color: Colors.text },
  askedLadder: { flex: 1 },
  startContainer: {
    position: "absolute",
    bottom: 0,
    left: 0,
    right: 0,
    padding: Spacing.roomy,
    paddingTop: Spacing.xxl,
  },
});
