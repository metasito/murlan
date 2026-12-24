import React, { useEffect, useRef, useState } from "react";
import {
  View,
  Text,
  StyleSheet,
  Pressable,
  BackHandler,
  ActivityIndicator,
} from "react-native";
import { useOrientedWindow } from "@/lib/device/orientation";
import Animated from "react-native-reanimated";
import { useNavigation } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useOnlineRoom, useServerError } from "@/context/onlineGameHooks";
import { Colors, Font, FontSize, Motion, pressDim, Radius, Spacing, TeamColor, Type } from '@/lib/theme';
import { Panel } from "@/components/Panel";
import { ModeObject } from "@/components/ModeObject";
import { ModeIcon } from "@/components/lobbyPickers";
import { EmptyMedal, Figure, FIGURE_OVER_MEDAL } from "@/components/parts/Figure";
import { useAuth } from "@/context/AuthContext";
import { ScreenHeader } from "@/components/ScreenHeader";
import { CONTENT_H_PAD, MENU_MAX_W, MenuLayout, WIDE_MARGIN } from "@/components/MenuLayout";
import { MenuCard } from "@/components/MenuCard";
import { MenuButton } from "@/components/MenuButton";
import { a11yHidden, a11yState } from "@/lib/a11y";
import { useTranslation } from "@/lib/i18n";
import { teamForSeat, type GameMode } from "@/lib/game/gameEngine";
import { thereAndBack, useAmbient } from "@/lib/motion";

interface ModeOption {
  maxPlayers: number;
  gameMode: GameMode;
  label: string;
  desc: string;
  playerLabel: string;
}

// Built with the current `t` on every render (see useModes below) rather
// than frozen at import time, so the mode cards follow a live language
// change with no app restart.
function buildModes(t: ReturnType<typeof useTranslation>["t"]): ModeOption[] {
  return [
    {
      maxPlayers: 2,
      gameMode: "free_for_all",
      label: t("quickmatch.mode2Label"),
      desc: t("quickmatch.mode1v1Desc"),
      playerLabel: "2",
    },
    {
      maxPlayers: 3,
      gameMode: "free_for_all",
      label: t("quickmatch.modeTrioLabel"),
      desc: t("quickmatch.modeTrioDesc"),
      playerLabel: "3",
    },
    {
      maxPlayers: 4,
      gameMode: "free_for_all",
      label: t("quickmatch.mode4FreeLabel"),
      desc: t("quickmatch.mode4FreeDesc"),
      playerLabel: "4",
    },
    {
      maxPlayers: 4,
      gameMode: "teams",
      label: t("quickmatch.mode2v2Label"),
      desc: t("quickmatch.mode2v2Desc"),
      playerLabel: "4",
    },
  ];
}

/** Who a way to play seats: the player first, then a medal for everyone the match is looking for. */
function Seats({ mode, me, width }: { mode: ModeOption; me: string; width: number }) {
  const four = mode.maxPlayers === FOUR_ROUND.length;
  const abreast = four ? 2 : mode.maxPlayers;
  const medal = Math.min(MEDAL_MAX[mode.maxPlayers], (width - SEATS_GAP * (abreast - 1)) / abreast);
  return (
    <View style={[styles.seats, { paddingTop: medal * FIGURE_OVER_MEDAL, maxWidth: four ? 2 * medal + SEATS_GAP + 1 : undefined }]} {...a11yHidden()}>
      {(four ? FOUR_ROUND : [0, 1, 2].slice(0, mode.maxPlayers)).map((seat) => {
        const team = teamForSeat(seat, mode.maxPlayers, mode.gameMode);
        const ring = team && <View style={[styles.teamRing, { borderColor: TeamColor[team] }]} />;
        return (
          <View key={seat}>
            {seat === 0 ? <Figure name={me} size={medal} /> : <EmptyMedal size={medal} />}
            {ring}
          </View>
        );
      })}
    </View>
  );
}

const PULSE = thereAndBack({ transform: [{ scale: 1 }] }, { transform: [{ scale: 1.15 }] });

export default function QuickmatchScreen() {
  const insets = useSafeAreaInsets();
  const { t } = useTranslation();
  const MODES = React.useMemo(() => buildModes(t), [t]);
  const { width: W, height: H } = useOrientedWindow();
  const { quickmatch, leaveRoom } = useOnlineRoom();
  const error = useServerError("lobby");
  const navigation = useNavigation();
  const me = useAuth().user?.username ?? "";

  const [phase, setPhase] = useState<"selecting" | "searching">("selecting");
  const [selectedMode, setSelectedMode] = useState<ModeOption | null>(null);
  const [dotCount, setDotCount] = useState(0);

  const isLandscape = W > H;

  const handleCancelSearch = React.useCallback(() => {
    leaveRoom();
    setPhase("selecting");
    setSelectedMode(null);
  }, [leaveRoom]);

  useEffect(() => {
    const sub = BackHandler.addEventListener("hardwareBackPress", () => {
      if (phase === "searching") {
        handleCancelSearch();
      } else {
        const parent = navigation.getParent();
        if (parent) parent.goBack();
        else navigation.goBack();
      }
      return true;
    });
    return () => sub.remove();
  }, [phase, handleCancelSearch, navigation]);

  const searching = phase === "searching";
  const pulseAnim = useAmbient(searching ? { keyframes: PULSE, duration: Motion.duration.dwell * 2 } : null);

  useEffect(() => {
    if (phase !== "searching") return;
    const id = setInterval(() => {
      setDotCount((d) => (d + 1) % 4);
    }, 500);
    return () => clearInterval(id);
  }, [phase]);

  const latestSearch = useRef(0);
  const search = (mode: ModeOption) => {
    const id = ++latestSearch.current;
    void quickmatch(mode.maxPlayers, mode.gameMode).then((mayBeMatching) => {
      if (id === latestSearch.current && !mayBeMatching) setPhase("selecting");
    });
  };

  const handleSelectMode = (mode: ModeOption) => {
    setSelectedMode(mode);
    search(mode);
    setPhase("searching");
  };

  const handleRetry = () => {
    if (selectedMode) search(selectedMode);
  };

  const handleCancelHome = () => {
    const parent = navigation.getParent();
    if (parent) parent.goBack();
    else navigation.goBack();
  };

  const dots = ".".repeat(dotCount) + "\u00A0".repeat(3 - dotCount);

  if (phase === "selecting") {
    const hPad = isLandscape ? 2 * WIDE_MARGIN : insets.left + insets.right + 2 * CONTENT_H_PAD;
    const availW = W - hPad;
    const columns = isLandscape ? MODES.length : 2;
    const cardW = Math.floor((Math.min(availW, isLandscape ? MENU_MAX_W : GRID_MAX_W) - Spacing.cosy * (columns - 1)) / columns);

    return (
      <MenuLayout scrollable={true} centered={false}>
        <ScreenHeader object="online" title={t("quickmatch.title")} onBack={handleCancelHome} />

        <View style={[styles.selectBody, isLandscape && styles.selectBodyLandscape]}>
          <Text style={styles.lead}>
            {t("quickmatch.subtitle", { mode2v2: t("quickmatch.mode2v2Label") })}
          </Text>

          <View testID="quickmatch-modes" style={[styles.modeCardsRow, isLandscape && styles.modeCardsRowLandscape]}>
            {MODES.map((mode) => (
              <Panel key={`${mode.maxPlayers}-${mode.gameMode}`} style={isLandscape ? styles.modePanel : { width: cardW }}>
              <Pressable
                style={pressDim(styles.modeCard, isLandscape && styles.modeCardLandscape)}
                onPress={() => handleSelectMode(mode)}
                accessibilityLabel={t("quickmatch.modeCardA11yLabel", {
                  mode: mode.label,
                  players: mode.playerLabel,
                  description: mode.desc,
                })}
                {...a11yState({ role: "button" })}
              >
                <Seats mode={mode} me={me} width={cardW - 2 * CARD_PAD} />
                <Text style={[styles.modeLabel, isLandscape && styles.modeLabelSmall]} {...a11yHidden()}>{mode.label}</Text>
                <Text style={styles.modeDesc} {...a11yHidden()}>{mode.desc}</Text>
              </Pressable>
              </Panel>
            ))}
          </View>
        </View>
      </MenuLayout>
    );
  }

  return (
    <MenuLayout scrollable={false} centered={true}>
      <View style={[styles.searchContent, isLandscape && styles.searchContentLandscape]}>
        <Animated.View style={[styles.globeWrapper, pulseAnim]}>
          <ModeObject mode="online" size={isLandscape ? GLOBE_SMALL : GLOBE} />
        </Animated.View>

        <MenuCard style={styles.searchCard}>
          <View style={styles.searchCardBody}>
            {selectedMode && (
              <View style={styles.selectedModeTag}>
                <ModeIcon mode={selectedMode.gameMode} size="s" color={Colors.text} />
                <Text style={styles.selectedModeText}>{selectedMode.label}</Text>
              </View>
            )}

            {error ? (
              <>
                <Text style={styles.errorText}>{error.text}</Text>
                <MenuButton label={t("common.retry")} onPress={handleRetry} size="sm" />
              </>
            ) : (
              <>
                <ActivityIndicator color={Colors.accentText} size="small" />
                <Text style={styles.searchingLabel}>
                  {t("quickmatch.searching")}<Text style={styles.dots}>{dots}</Text>
                </Text>
                <Text style={styles.subtitle}>{t("quickmatch.searchingSubtitle")}</Text>
              </>
            )}
          </View>
        </MenuCard>
      </View>

      <MenuButton
        label={t("common.cancel")}
        onPress={handleCancelSearch}
        variant="secondary"
        size="sm"
        fullWidth={false}
        style={styles.cancelBtn}
      />
    </MenuLayout>
  );
}

/** Two columns read as a grid up to here; wider, the cards would stretch into banners. */
const GRID_MAX_W = 460;
/** The seats of a table of four two by two, so that partners stand across from each other. */
const FOUR_ROUND = [0, 1, 3, 2];
const MEDAL_MAX: Record<number, number> = { 2: 54, 3: 42, 4: 32 };
const SEATS_GAP = 14;
const SEATS_H = 92;
const GLOBE = 150;
const GLOBE_SMALL = 130;
const CARD_PAD = Spacing.snug;
const SEARCH_CARD_MAX_W = 340;
const LANDSCAPE_GAP = 28;
const DESC_LINE_H = 16;

const styles = StyleSheet.create({
  selectBody: {
    gap: Spacing.roomy,
    paddingVertical: Spacing.md,
  },
  selectBodyLandscape: { flexGrow: 1, justifyContent: "center", gap: Spacing.md },
  lead: { ...Type.body, fontSize: FontSize.md, textAlign: "center" },
  modeCardsRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    justifyContent: "center",
    gap: Spacing.cosy,
  },
  modeCardsRowLandscape: { flexWrap: "nowrap" },
  modePanel: { flex: 1 },
  modeCard: {
    flex: 1,
    paddingVertical: Spacing.lg,
    paddingHorizontal: CARD_PAD,
    alignItems: "center",
    gap: Spacing.sm,
  },
  modeCardLandscape: { paddingVertical: Spacing.roomy },
  seats: { flexDirection: "row", alignItems: "center", alignContent: "center", justifyContent: "center", flexWrap: "wrap", gap: SEATS_GAP, height: SEATS_H },
  teamRing: { position: "absolute", top: -4, right: -4, bottom: -4, left: -4, borderRadius: Radius.full, borderWidth: 2 },
  modeLabel: { ...Type.heading, fontSize: FontSize.lg, textAlign: "center" },
  modeLabelSmall: { fontSize: FontSize.md },
  modeDesc: { ...Type.caption, textAlign: "center", lineHeight: DESC_LINE_H },
  cancelBtn: { alignSelf: "center", paddingHorizontal: Spacing.xl },
  searchContent: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    gap: Spacing.lg,
    paddingHorizontal: Spacing.md,
    width: "100%",
  },
  searchContentLandscape: { flexDirection: "row", gap: LANDSCAPE_GAP },
  globeWrapper: { alignItems: "center", justifyContent: "center" },
  searchCard: { width: "100%", maxWidth: SEARCH_CARD_MAX_W, marginBottom: 0 },
  searchCardBody: { alignItems: "center", gap: Spacing.sm, paddingVertical: Spacing.xs },
  selectedModeTag: {
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.slim,
    backgroundColor: Colors.fillStrong,
    borderRadius: Radius.full,
    paddingHorizontal: Spacing.cosy,
    paddingVertical: Spacing.xs,
    borderWidth: 1,
    borderColor: Colors.edge,
  },
  selectedModeText: {
    fontFamily: Font.name,
    color: Colors.accentText,
    fontSize: FontSize.sm,
  },
  searchingLabel: { ...Type.heading, textAlign: "center" },
  dots: { color: Colors.accentText },
  subtitle: { ...Type.body, textAlign: "center" },
  errorText: { ...Type.body, fontSize: FontSize.md, color: Colors.dangerDim, textAlign: "center" },
});
