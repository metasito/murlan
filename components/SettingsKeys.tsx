import React from "react";
import { StyleSheet, Text, View } from "react-native";
import Ionicons from "@expo/vector-icons/Ionicons";
import { MenuButton } from "@/components/MenuButton";
import { nameFit } from "@/components/nameFit";
import { ASIDE_GAP, type Page } from "@/components/pageFrame";
import { CardFan } from "@/components/parts/CardFan";
import { JESTER } from "@/components/parts/figureModel";
import { frameWidth } from "@/components/parts/Frame";
import { Portrait } from "@/components/parts/Portrait";
import { SlabKey, SlabText } from "@/components/parts/Slab";
import { Sunk } from "@/components/parts/Track";
import { useTextRoom } from "@/components/textRoom";
import { a11yGroup, a11yHidden } from "@/lib/a11y";
import type { Card } from "@/lib/game/gameEngine";
import { useTranslation } from "@/lib/i18n";
import { Colors, Font, FontSize, IconSize, Menu, Radius, Spacing, Type } from "@/lib/theme";

export interface SettingsAction {
  icon: React.ReactElement;
  /** What stands on the key. */
  word: string;
  /** What it is called in full, where that is more. */
  label?: string;
  hint?: string;
  onPress: () => void;
  busy?: boolean;
  testID?: string;
}

const KEY = { least: 46, most: 60 };
/** The last key's own side, under the page's foot. */
const SIDE = Spacing.xs;
const WORDS = { alone: 17, shared: 15, narrow: FontSize.sm };
const FINAL_W = 190;
/** A key narrower than this has less air beside its icon. */
const NARROW = 124;
const PLATE_H = 58;
const PORTRAIT_UPRIGHT = 92;
const GOLD_H = 56;
const INVITE_W = 360;
const FAN_H = { least: 96, most: 230 };
const FAN: Card[] = (["10", "J", "Q", "K", "A"] as const).map((rank) => ({ id: `fan_${rank}`, rank, suit: "hearts", isJoker: false }));

function ActionKey({ action, alone, w, h, final = false }: { action: SettingsAction; /** In a row of its own. */ alone: boolean; w: number; h: number; final?: boolean }) {
  const { icon, word, label = word, hint, onPress, busy, testID } = action;
  const narrow = w < NARROW;
  return (
    <SlabKey testID={testID} label={label} hint={hint} onPress={onPress} feedback="selection" disabled={busy} busy={busy} style={{ height: h, width: w }}>
      <View style={[styles.icon, alone && styles.airy, narrow && styles.close]} {...a11yHidden()}>{icon}</View>
      <View style={[styles.word, alone && styles.first, narrow && styles.close]}>
        <SlabText size={alone ? WORDS.alone : narrow ? WORDS.narrow : WORDS.shared} lines={2} align="left" color={final ? Colors.dangerDim : Colors.text}>{word}</SlabText>
      </View>
    </SlabKey>
  );
}

/** The keys in their rows, as high as the page lets them be, over what stands at its foot. */
function Rows({ page, rows, footH, children }: { page: Page; rows: readonly SettingsAction[][]; /** What the foot takes with the air over it. */ footH: number; children: React.ReactNode }) {
  const text = useTextRoom();
  const { lying, h: room, slab, across } = page;
  const w = lying ? slab : across;
  const h = Math.max(KEY.least * text, Math.min(KEY.most * text, (room - SIDE - footH) / rows.length - Spacing.sm));
  return (
    <View style={[styles.keys, { width: w }]}>
      {rows.map((row) => (
        <View key={row[0].word} style={styles.row}>
          {row.map((action) => <ActionKey key={action.word} action={action} alone={row.length === 1} w={(w - (row.length - 1) * Spacing.sm) / row.length} h={h} />)}
        </View>
      ))}
      {children}
    </View>
  );
}

const beside = ({ lying, h }: Page) => [styles.page, lying ? [styles.lying, { minHeight: h - SIDE }] : styles.upright];

/** Whose account this is, and what can be done with it, the one thing that is final on its own under the others; without one, the way to it. */
export function AccountKeys({ page, user, rows, last, onSignIn }: { page: Page; user: { username: string; email?: string | null } | null; rows: readonly SettingsAction[][]; last: SettingsAction; onSignIn: () => void }) {
  const { t } = useTranslation();
  const text = useTextRoom();
  const { lying } = page;
  const w = lying ? frameWidth(page, PLATE_H * text + Spacing.wide + SIDE) : PORTRAIT_UPRIGHT;
  const plate = lying ? page.w : page.across - w - Spacing.wide;
  const who = user?.username ?? t("settings.guest");
  const state = user ? user.email || t("settings.signedIn") : t("settings.noAccount");
  const lastH = KEY.least * text;
  return (
    <View style={beside(page)}>
      <View testID="settings-whose" style={[styles.whose, !lying && styles.beside, lying && { height: page.h - SIDE }]} {...a11yGroup(`${who}, ${state}`)}>
        <Portrait name={user?.username ?? JESTER} w={w} />
        <View style={[styles.plate, { width: plate, minHeight: PLATE_H * text }]} {...a11yHidden()}>
          <Sunk corner={Radius.md} />
          <Text numberOfLines={1} style={[styles.name, { fontSize: nameFit(who, plate - 2 * Spacing.cosy, FontSize.lg) }]}>{who}</Text>
          <Text numberOfLines={1} ellipsizeMode="middle" style={styles.state}>{state}</Text>
        </View>
      </View>
      {user ? (
        <Rows page={page} rows={rows} footH={lastH + Spacing.wide}>
          <View style={styles.last}>
            <ActionKey action={last} alone={false} final w={FINAL_W} h={lastH} />
          </View>
        </Rows>
      ) : (
        <View style={[styles.invite, { width: lying ? page.slab : page.across }]}>
          <Text style={styles.why}>{t("settings.signInWhy")}</Text>
          <View style={styles.goldRow}>
            <MenuButton label={t("settings.signIn")} onPress={onSignIn} />
          </View>
        </View>
      )}
    </View>
  );
}

/** Where to look for help: the tutorial first, then how the game is played and whom to tell. */
export function HelpKeys({ page, rows, foot, onTutorial }: { page: Page; rows: readonly SettingsAction[][]; foot: React.ReactNode; onTutorial: () => void }) {
  const { t } = useTranslation();
  const text = useTextRoom();
  const { lying, w, h } = page;
  const fan = Math.max(FAN_H.least, Math.min(FAN_H.most, lying ? h - SIDE - GOLD_H * text - Spacing.wide : w * 0.5));
  return (
    <View style={beside(page)}>
      <View style={styles.whose}>
        <CardFan cards={FAN} w={w} h={fan} />
        <MenuButton
          label={t("settings.tutorialAgain")}
          onPress={onTutorial}
          icon={<Ionicons name="school" size={IconSize.m} color={Colors.actionInk} {...a11yHidden()} />}
          style={{ width: w }}
          testID="settings-tutorial"
        />
      </View>
      <Rows page={page} rows={rows} footH={(FontSize.sm * 2 + Spacing.md) * text}>
        <View style={styles.foot}>{foot}</View>
      </Rows>
    </View>
  );
}

const styles = StyleSheet.create({
  icon: { marginLeft: Spacing.cosy },
  airy: { marginLeft: Spacing.md },
  word: { flexShrink: 1, marginLeft: Spacing.sm, marginRight: Spacing.cosy },
  /** A row's words begin at one edge under one another. */
  first: { flexGrow: 1, marginLeft: Spacing.cosy },
  close: { marginLeft: Spacing.slim, marginRight: 0 },
  page: { flexGrow: 1 },
  lying: { flexDirection: "row", alignItems: "center", gap: ASIDE_GAP },
  upright: { gap: Spacing.lg },
  whose: { alignItems: "center", justifyContent: "center", gap: Spacing.wide },
  beside: { flexDirection: "row" },
  plate: { justifyContent: "center", paddingHorizontal: Spacing.cosy, paddingVertical: Spacing.sm },
  name: { fontFamily: Font.title, color: Menu.words, textAlign: "center" },
  state: { ...Type.body, color: Colors.text, textAlign: "center" },
  keys: { gap: Spacing.sm },
  row: { flexDirection: "row", gap: Spacing.sm },
  last: { flexDirection: "row", justifyContent: "flex-end", paddingTop: Spacing.sm },
  foot: { paddingTop: Spacing.xs },
  invite: { alignItems: "center", gap: Spacing.lg },
  why: { ...Type.body, fontSize: FontSize.lg, lineHeight: FontSize.lg * 1.4, color: Menu.words, textAlign: "center", maxWidth: INVITE_W },
  goldRow: { alignSelf: "center", width: "100%", maxWidth: INVITE_W },
});
