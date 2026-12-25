import React from "react";
import { StyleSheet, Text, View } from "react-native";
import { nameFit } from "@/components/nameFit";
import { ASIDE_GAP, type Page } from "@/components/pageFrame";
import { JESTER } from "@/components/parts/figureModel";
import { frameWidth } from "@/components/parts/Frame";
import { Portrait } from "@/components/parts/Portrait";
import { SlabKey, SlabText } from "@/components/parts/Slab";
import { Sunk } from "@/components/parts/Track";
import { useTextRoom } from "@/components/textRoom";
import { a11yGroup, a11yHidden } from "@/lib/a11y";
import { useTranslation } from "@/lib/i18n";
import { Colors, Font, FontSize, Menu, Radius, Spacing, Type } from "@/lib/theme";

export interface SettingsAction {
  icon: React.ReactElement | null;
  /** What stands on the key. */
  word: string;
  /** What it is called in full, where that is more. */
  label?: string;
  hint?: string;
  onPress: () => void;
  busy?: boolean;
  /** `asked`: what players come here for, before and larger than the rest. `theirs`: still wanted of their account, on the plate with their name. `account`: the rest of it. `final`: not to be undone, apart from the others, in red. */
  rank?: "asked" | "theirs" | "account" | "final";
  testID?: string;
}

const KEY_H = 46;
const ASKED_H = 56;
/** The last key's own side, under the page's foot. */
const SIDE = Spacing.xs;
const WORDS = { asked: 17, rest: 15, narrow: FontSize.sm };
const FINAL_W = 190;
const COLUMNS = 2;
/** A key narrower than this has less air beside its icon. */
const NARROW = 124;
const PLATE_H = 58;
const PORTRAIT_UPRIGHT = 92;

function ActionKey({ action, large, w }: { action: SettingsAction; large: boolean; w: number }) {
  const { icon, word, label = word, hint, onPress, busy, rank, testID } = action;
  const text = useTextRoom();
  return (
    <SlabKey testID={testID} label={label} hint={hint} onPress={onPress} feedback="selection" disabled={busy} busy={busy} style={{ height: (large ? ASKED_H : KEY_H) * text, width: w }}>
      <View style={[styles.icon, w < NARROW && styles.close]} {...a11yHidden()}>{icon}</View>
      <View style={[styles.word, w < NARROW && styles.close]}>
        <SlabText size={large ? WORDS.asked : w < NARROW ? WORDS.narrow : WORDS.rest} lines={2} align="left" color={rank === "final" ? Colors.dangerDim : Colors.text}>{word}</SlabText>
      </View>
    </SlabKey>
  );
}

/** Whose account this is: their figure, their name, and whether they are signed in. */
function Whose({ name, page, wanted }: { name: string | null; page: Page; wanted?: SettingsAction }) {
  const { t } = useTranslation();
  const { lying } = page;
  const text = useTextRoom();
  const w = lying ? frameWidth(page, PLATE_H * text + Spacing.wide + SIDE) : PORTRAIT_UPRIGHT;
  const plate = lying ? page.w : page.across - w - Spacing.wide;
  const who = name ?? t("settings.guest");
  const state = t(name === null ? "settings.noAccount" : "settings.signedIn");
  const named = <Text numberOfLines={1} style={[styles.name, { fontSize: nameFit(who, plate - 2 * Spacing.cosy, FontSize.lg) }]}>{who}</Text>;
  return (
    <View testID="settings-whose" style={[styles.whose, !lying && styles.beside, lying && { height: page.h - SIDE }]} {...(!wanted && a11yGroup(`${who}, ${state}`))}>
      <Portrait name={name ?? JESTER} w={w} />
      {wanted ? (
        <SlabKey label={`${who}. ${wanted.word}`} onPress={wanted.onPress} feedback="selection" style={{ width: plate, height: PLATE_H * text }}>
          <View style={styles.wanted} {...a11yHidden()}>
            {named}
            <Text numberOfLines={1} style={styles.state}>{wanted.word}</Text>
          </View>
        </SlabKey>
      ) : (
        <View style={[styles.plate, { width: plate, minHeight: PLATE_H * text }]} {...a11yHidden()}>
          <Sunk corner={Radius.md} />
          {named}
          <Text numberOfLines={1} style={styles.state}>{state}</Text>
        </View>
      )}
    </View>
  );
}

/** What is not a setting: whose account it is, and beside them the keys, the one that is final on its own under the others. */
export function SettingsKeys({ actions, name, page, foot }: { actions: readonly SettingsAction[]; /** The player's, signed in. */ name: string | null; page: Page; /** Beside the last key, where that has a row to itself. */ foot?: React.ReactNode }) {
  const { lying, h } = page;
  const asked = actions.filter(({ rank }) => rank === "asked");
  const account = actions.filter(({ rank }) => rank === "account");
  const rest = actions.filter(({ rank }) => rank === undefined);
  const last = actions.find(({ rank }) => rank === "final");
  const w = lying ? page.slab : page.across;
  // A guest has as few of the one as of the other, and none of them weighs more.
  const even = account.length === 0;
  const widthOf = (n: number) => (w - (n - 1) * Spacing.sm) / n;
  return (
    <View style={[styles.page, lying ? [styles.lying, { minHeight: h - SIDE }] : styles.upright]}>
      <Whose name={name} page={page} wanted={actions.find(({ rank }) => rank === "theirs")} />
      <View style={[styles.keys, { width: w }, !lying && styles.fills]}>
        <View style={styles.row}>
          {asked.map((action) => <ActionKey key={action.word} action={action} large w={widthOf(COLUMNS)} />)}
        </View>
        {account.length > 0 && (
          <View style={styles.row}>
            {account.map((action) => <ActionKey key={action.word} action={action} large={false} w={widthOf(account.length)} />)}
          </View>
        )}
        <View style={styles.row}>
          {rest.map((action) => <ActionKey key={action.word} action={action} large={even} w={widthOf(rest.length)} />)}
        </View>
        <View style={[styles.last, !lying && styles.atFoot]}>
          <View style={styles.foot}>{foot}</View>
          {last && <ActionKey action={last} large={false} w={FINAL_W} />}
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  icon: { marginLeft: Spacing.cosy },
  word: { flexShrink: 1, marginLeft: Spacing.sm, marginRight: Spacing.cosy },
  close: { marginLeft: Spacing.slim, marginRight: 0 },
  page: { flexGrow: 1 },
  lying: { flexDirection: "row", alignItems: "center", gap: ASIDE_GAP },
  upright: { gap: Spacing.lg },
  whose: { alignItems: "center", justifyContent: "center", gap: Spacing.wide },
  beside: { flexDirection: "row" },
  plate: { justifyContent: "center", paddingHorizontal: Spacing.cosy, paddingVertical: Spacing.sm },
  name: { fontFamily: Font.title, color: Menu.words, textAlign: "center" },
  wanted: { flex: 1, alignItems: "center", justifyContent: "center" },
  state: { ...Type.body, color: Colors.text, textAlign: "center" },
  keys: { gap: Spacing.sm },
  fills: { flexGrow: 1 },
  row: { flexDirection: "row", flexWrap: "wrap", gap: Spacing.sm },
  last: { flexDirection: "row", alignItems: "center", paddingTop: Spacing.sm },
  atFoot: { marginTop: "auto" },
  foot: { flex: 1 },
});
