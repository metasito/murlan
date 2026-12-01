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
import Ionicons from "@expo/vector-icons/Ionicons";
import { useOnlineRoom, useServerError } from "@/context/onlineGameHooks";
import { LinearGradient } from "expo-linear-gradient";
import { Colors, FontSize, Gradient, Motion, Radius, Shadow, Spacing, TopEdgeLight, Type } from '@/lib/theme';
import { ScreenHeader } from "@/components/ScreenHeader";
import { MenuLayout, CONTENT_H_PAD } from "@/components/MenuLayout";
import { MenuCard } from "@/components/MenuCard";
import { MenuButton } from "@/components/MenuButton";
import { a11yHidden, a11yState } from "@/lib/a11y";
import { useTranslation } from "@/lib/i18n";
import { undelivered } from "@/lib/sendIntent";
import type { GameMode } from "@/lib/game/gameEngine";
import { thereAndBack, useAmbient } from "@/lib/motion";

interface ModeOption {
  maxPlayers: number;
  gameMode: GameMode;
  icon: keyof typeof Ionicons.glyphMap;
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
      icon: "person-outline",
      label: t("quickmatch.mode1v1Label"),
      desc: t("quickmatch.mode1v1Desc"),
      playerLabel: "2",
    },
    {
      maxPlayers: 3,
      gameMode: "free_for_all",
      icon: "people-outline",
      label: t("quickmatch.modeTrioLabel"),
      desc: t("quickmatch.modeTrioDesc"),
      playerLabel: "3",
    },
    {
      maxPlayers: 4,
      gameMode: "free_for_all",
      icon: "apps-outline",
      label: t("quickmatch.mode4FreeLabel"),
      desc: t("quickmatch.mode4FreeDesc"),
      playerLabel: "4",
    },
    {
      maxPlayers: 4,
      gameMode: "teams",
      icon: "shield-half-outline",
      label: t("quickmatch.mode2v2Label"),
      desc: t("quickmatch.mode2v2Desc"),
      playerLabel: "4",
    },
  ];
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
    void quickmatch(mode.maxPlayers, mode.gameMode).then((outcome) => {
      if (id === latestSearch.current && undelivered(outcome)) setPhase("selecting");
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
    const hPad = insets.left + insets.right + 2 * CONTENT_H_PAD;
    const availW = W - hPad;
    const cardW = isLandscape
      ? Math.floor((availW - 3 * Spacing.cosy) / 4)
      : Math.floor((Math.min(availW, GRID_MAX_W) - Spacing.cosy) / 2);

    return (
      <MenuLayout scrollable={true} centered={false}>
        <ScreenHeader title={t("quickmatch.title")} onBack={handleCancelHome} />

        <View style={styles.selectBody}>
          <Text style={styles.lead}>
            {isLandscape ? t("quickmatch.subtitleShort") : t("quickmatch.subtitle")}
          </Text>

          <View style={[styles.modeCardsRow, isLandscape && styles.modeCardsRowLandscape]}>
            {MODES.map((mode) => (
              <Pressable
                key={`${mode.maxPlayers}-${mode.gameMode}`}
                style={({ pressed }) => [
                  styles.modeCard,
                  { width: cardW },
                  isLandscape && styles.modeCardLandscape,
                  pressed && styles.modeCardPressed,
                ]}
                onPress={() => handleSelectMode(mode)}
                accessibilityLabel={t("quickmatch.modeCardA11yLabel", {
                  mode: mode.label,
                  players: mode.playerLabel,
                  description: mode.desc,
                })}
                {...a11yState({ role: "button" })}
              >
                <LinearGradient
                  colors={Gradient.menuCard}
                  start={{ x: 0.2, y: 0 }}
                  end={{ x: 0.8, y: 1 }}
                  style={StyleSheet.absoluteFill}
                />
                <View pointerEvents="none" style={styles.modeCardLight} />
                <View style={styles.modeIconRow} {...a11yHidden()}>
                  <View style={[styles.modeIconBg, isLandscape && styles.modeIconBgSmall]}>
                    <Ionicons name={mode.icon} size={isLandscape ? MODE_ICON_SMALL : MODE_ICON} color={Colors.gold} {...a11yHidden()} />
                  </View>
                  <View style={styles.playerBadge}>
                    <Text style={styles.playerBadgeText}>{mode.playerLabel}</Text>
                  </View>
                </View>
                <Text style={[styles.modeLabel, isLandscape && styles.modeLabelSmall]} {...a11yHidden()}>{mode.label}</Text>
                <Text style={styles.modeDesc} {...a11yHidden()}>{mode.desc}</Text>
              </Pressable>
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
          <View style={[styles.globeHalo, isLandscape && styles.globeHaloSmall]}>
            <View style={[styles.globeCircle, isLandscape && styles.globeCircleSmall]}>
              <Ionicons name="earth-outline" size={isLandscape ? GLOBE_ICON_SMALL : GLOBE_ICON} color={Colors.gold} {...a11yHidden()} />
            </View>
          </View>
        </Animated.View>

        <MenuCard style={styles.searchCard}>
          <View style={styles.searchCardBody}>
            {selectedMode && (
              <View style={styles.selectedModeTag}>
                <Ionicons name={selectedMode.icon} size={TAG_ICON} color={Colors.gold} {...a11yHidden()} />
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
                <ActivityIndicator color={Colors.gold} size="small" />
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
const MODE_ICON = 26;
const MODE_ICON_SMALL = 20;
const MODE_DISC = 52;
const MODE_DISC_SMALL = 38;
const BADGE_SIZE = 22;
const BADGE_OFFSET = -Spacing.xs;
const GLOBE_ICON = 56;
const GLOBE_ICON_SMALL = 34;
const GLOBE = 112;
const GLOBE_SMALL = 72;
const GLOBE_HALO = 18;
const TAG_ICON = 14;
const SEARCH_CARD_MAX_W = 340;
const LANDSCAPE_GAP = 28;
const DESC_LINE_H = 16;

const styles = StyleSheet.create({
  selectBody: {
    gap: Spacing.md,
    paddingVertical: Spacing.md,
  },
  lead: { ...Type.body, fontSize: FontSize.md, textAlign: "center" },
  modeCardsRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    justifyContent: "center",
    gap: Spacing.cosy,
  },
  modeCardsRowLandscape: { flexWrap: "nowrap" },
  modeCard: {
    backgroundColor: Colors.felt,
    borderRadius: Radius.lg,
    borderWidth: 1,
    borderColor: Colors.border,
    overflow: "hidden",
    paddingVertical: Spacing.lg,
    paddingHorizontal: Spacing.md,
    alignItems: "center",
    gap: Spacing.sm,
    ...Shadow.dark,
  },
  modeCardLandscape: { paddingVertical: Spacing.md, paddingHorizontal: Spacing.snug, gap: Spacing.xs },
  modeCardPressed: { borderColor: Colors.goldStrong },
  modeCardLight: { ...TopEdgeLight },
  modeIconRow: {
    alignItems: "center",
    justifyContent: "center",
    marginBottom: Spacing.xs,
  },
  modeIconBg: {
    width: MODE_DISC,
    height: MODE_DISC,
    borderRadius: Radius.full,
    backgroundColor: Colors.goldMuted,
    borderWidth: 1,
    borderColor: Colors.goldSoft,
    alignItems: "center",
    justifyContent: "center",
  },
  modeIconBgSmall: { width: MODE_DISC_SMALL, height: MODE_DISC_SMALL },
  playerBadge: {
    position: "absolute",
    top: BADGE_OFFSET,
    right: BADGE_OFFSET * 2,
    backgroundColor: Colors.gold,
    borderRadius: Radius.full,
    minWidth: BADGE_SIZE,
    height: BADGE_SIZE,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: Spacing.xs,
  },
  playerBadgeText: {
    fontFamily: "Rajdhani_700Bold",
    fontSize: FontSize.sm,
    color: Colors.badgeInk,
    fontVariant: ["tabular-nums"],
  },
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
  globeHalo: {
    padding: GLOBE_HALO / 2,
    borderRadius: Radius.full,
    borderWidth: 1,
    borderColor: Colors.goldSoft,
    backgroundColor: Colors.goldGhost,
  },
  globeHaloSmall: { padding: Spacing.slim },
  globeCircle: {
    width: GLOBE,
    height: GLOBE,
    borderRadius: Radius.full,
    backgroundColor: Colors.felt,
    borderWidth: 2,
    borderColor: Colors.gold,
    alignItems: "center",
    justifyContent: "center",
  },
  globeCircleSmall: { width: GLOBE_SMALL, height: GLOBE_SMALL },
  searchCard: { width: "100%", maxWidth: SEARCH_CARD_MAX_W, marginBottom: 0 },
  searchCardBody: { alignItems: "center", gap: Spacing.sm, paddingVertical: Spacing.xs },
  selectedModeTag: {
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.slim,
    backgroundColor: Colors.goldMuted,
    borderRadius: Radius.full,
    paddingHorizontal: Spacing.cosy,
    paddingVertical: Spacing.xs,
    borderWidth: 1,
    borderColor: Colors.goldBorder,
  },
  selectedModeText: {
    fontFamily: "Rajdhani_600SemiBold",
    color: Colors.gold,
    fontSize: FontSize.sm,
  },
  searchingLabel: { ...Type.heading, textAlign: "center" },
  dots: { color: Colors.gold },
  subtitle: { ...Type.body, textAlign: "center" },
  errorText: { ...Type.body, fontSize: FontSize.md, color: Colors.dangerDim, textAlign: "center" },
});
