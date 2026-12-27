import React, { useEffect, useState } from "react";
import { StyleSheet, Text, View } from "react-native";
import Animated, { Easing, ReduceMotion, useAnimatedStyle, withTiming } from "react-native-reanimated";
import { LookBack } from "@/components/LookBack";
import { boxStyle } from "@/components/boxStyle";
import { BY_MODE, CLOTHS, LookPicker } from "@/components/LookPicker";
import { lean, lookPlaces, type LookPlaces } from "@/components/lookPlaces";
import { fitSize } from "@/components/nameFit";
import type { Page } from "@/components/pageFrame";
import { useCloth } from "@/components/table/cloth";
import { sharpCloth, wholeCloth } from "@/components/table/tableArt";
import { rimWideFor, TablePicture } from "@/components/table/tablePicture";
import { turnGlow } from "@/components/table/turnGlow";
import { useTextRoom } from "@/components/textRoom";
import { useSettings } from "@/context/SettingsContext";
import { a11yHidden } from "@/lib/a11y";
import { usePrefersReducedMotion } from "@/lib/accessibility";
import { CARD_BACK_IDS, cardBackNameKey, TABLE_FELT_IDS, type CardBackId, type TableFeltId } from "@/lib/cosmetics";
import { useOrientedWindow } from "@/lib/device/orientation";
import { useTranslation } from "@/lib/i18n";
import { useOwnedValue } from "@/lib/motion";
import { fetchInTurn } from "@/lib/pictures";
import { useDensity } from "@/lib/sharp";
import { Font, Menu, Motion, motionMs, Type, TEXT_FIT_MIN_SCALE } from "@/lib/theme";
import { clamp01, eased, mix } from "@/lib/timeline/easing";
import { evenly } from "@/lib/evenly";

/** How far the table reaches past the window at either side at the least, in shares of it, and up behind the foot of the title row. */
const PAST = 0.18;
const BEHIND_TITLE = 12;
/** How thick its rail is, with a little air under it, in shares of the table's width. */
const RAIL = 0.0265;
/** The light the chosen back lies in, in shares of that back. */
const LIGHT = { w: 3.1, h: 1.75 };
/** The chosen back's name. */
const NAME = { letter: 0.64, least: 16, full: 44 };
/** The spot a cloth spreads from, in shares of what it grows to. */
const SPOT = 0.04;
const SPREADS = Easing.inOut(Easing.quad);
/** How the chosen back lies, and how high it comes over the cloth on the way there. */
const LIES = -6;
const LIFT = 0.16;

/** Whether all of it stands in the page, and nothing has to scroll. */
export const lookFits = (page: Page, text: number) => places(page, text).h <= page.h;

const tableWide = ({ across, left, right, top, h, foot }: Page) => Math.max((across + left + right) * (1 + 2 * PAST), rimWideFor(h + foot + BEHIND_TITLE));

/** The table's rim behind the page: past the window at either side. */
const rimBehind = (page: Page, { width, height }: { width: number; height: number }) => ({ x: (width - tableWide(page)) / 2, y: page.top - BEHIND_TITLE, w: tableWide(page), h: height });

const places = (page: Page, text: number) => lookPlaces({ w: page.across, h: page.h, foot: page.foot, lying: page.lying, rail: tableWide(page) * RAIL - BEHIND_TITLE, backs: CARD_BACK_IDS.length, cloths: CLOTHS.length, text });

/** What is shown now, on what was shown before it: each time another comes it is a new layer. */
function useLayers<T>(value: T): readonly { value: T; id: number }[] {
  const [layers, setLayers] = useState<readonly { value: T; id: number }[]>([{ value, id: 0 }]);
  const top = layers[layers.length - 1];
  if (top.value !== value) setLayers([top, { value, id: top.id + 1 }]);
  return layers;
}

/** A cloth, and one just chosen spreading over the last out of the swatch that was pressed. */
function Cloth({ cloth, from, page }: { cloth: TableFeltId; from: number | null; page: Page }) {
  const reduceMotion = usePrefersReducedMotion();
  const { width, height } = useOrientedWindow();
  const at = places(page, useTextRoom());
  const left = page.left + Math.max(0, (width - page.across - page.left - page.right) / 2);
  const { chosen, cloths } = at;
  const come = useOwnedValue(from === null ? 1 : 0);
  useEffect(() => come.set(withTiming(1, { duration: motionMs("travel", reduceMotion), easing: SPREADS, reduceMotion: ReduceMotion.Never })), [come, reduceMotion]);
  const out = cloths[from ?? 0];
  const x = left + out.x + out.w / 2;
  const y = page.top + out.y + out.h / 2;
  // As far as the farthest corner of the window.
  const r = Math.hypot(Math.max(x, width - x), Math.max(y, height - y));
  const spreads = useAnimatedStyle(() => (reduceMotion ? { opacity: come.get() } : { transform: [...evenly(mix(SPOT, 1, come.get()))] }));
  const still = useAnimatedStyle(() => (reduceMotion ? {} : { transform: [...evenly(1 / mix(SPOT, 1, come.get()))] }));
  const light = { w: chosen.w * LIGHT.w, h: chosen.h * LIGHT.h };
  const table = (
    <TablePicture cloth={cloth} rim={rimBehind(page, { width, height })}>
      <View
        style={[turnGlow(cloth, "seat"), styles.at, boxStyle({ x: left + chosen.x + (chosen.w - light.w) / 2, y: page.top + chosen.y + (chosen.h - light.h) / 2, ...light })]}
        {...a11yHidden()}
      />
    </TablePicture>
  );
  if (from === null) return <View style={StyleSheet.absoluteFill}>{table}</View>;
  const round = { width: 2 * r, height: 2 * r };
  return (
    <Animated.View style={[styles.at, styles.spot, round, { left: x - r, top: y - r, borderRadius: r }, spreads]}>
      <Animated.View style={[round, still]}>
        <View style={[styles.at, { left: r - x, top: r - y, width, height }]}>{table}</View>
      </Animated.View>
    </Animated.View>
  );
}

/** The table itself, from edge to edge, in the cloth chosen. */
export function LookGround({ page }: { page: Page }) {
  const { cloth } = useSettings();
  const layers = useLayers(useCloth());
  const pressed = CLOTHS.findIndex((id) => id === (cloth ?? BY_MODE));
  const window = useOrientedWindow();
  const density = useDensity();
  const rim = rimBehind(page, window);
  const { of } = sharpCloth("verde", rim, window, density);
  useEffect(() => {
    let wanted = true;
    const sharp = TABLE_FELT_IDS.map((id) => [sharpCloth(id, rim, window, density).picture()]);
    void fetchInTurn([TABLE_FELT_IDS.map((id) => wholeCloth(id).picture()), ...sharp], () => wanted);
    return () => {
      wanted = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- a window that asks for the same copy has it
  }, [of]);
  return (
    <View testID="look-cloth" style={styles.whole} {...a11yHidden()}>
      {layers.map(({ value, id }) => (
        <Cloth key={id} cloth={value} from={id > 0 ? pressed : null} page={page} />
      ))}
    </View>
  );
}

/** A back on the cloth, thrown there out of the deck where it was just chosen. */
function Lying({ back, thrown, at }: { back: CardBackId; thrown: boolean; at: LookPlaces }) {
  const reduceMotion = usePrefersReducedMotion();
  const { chosen, deck } = at;
  const flight = useOwnedValue(thrown ? 0 : 1);
  useEffect(() => {
    flight.set(withTiming(1, { duration: reduceMotion ? motionMs("reveal", true) : Motion.throw.card, reduceMotion: ReduceMotion.Never }));
  }, [flight, reduceMotion]);
  const i = CARD_BACK_IDS.indexOf(back);
  const from = deck[i];
  const dx = from.x + from.w / 2 - (chosen.x + chosen.w / 2);
  const dy = from.y + from.h / 2 - (chosen.y + chosen.h / 2);
  const small = from.w / chosen.w;
  const leant = lean(i, CARD_BACK_IDS.length);
  const rise = chosen.h * LIFT;
  const pose = useAnimatedStyle(() => {
    const t = flight.get();
    if (reduceMotion) return { opacity: t, transform: [{ rotate: `${LIES}deg` }] };
    const e = eased(t, "out");
    const air = Math.sin(Math.PI * e);
    return {
      opacity: 1,
      transform: [
        { translateX: mix(dx, 0, e) },
        { translateY: mix(dy, 0, e) - air * rise },
        ...evenly(mix(small, 1, e) * (1 + air * LIFT)),
        { rotate: `${mix(leant, LIES, eased(clamp01(t), "back"))}deg` },
      ],
    };
  });
  return (
    <Animated.View style={[styles.at, { left: chosen.x, top: chosen.y }, pose]}>
      <LookBack back={back} w={chosen.w} />
    </Animated.View>
  );
}

/** A table being laid: the backs and the cloths to choose from, and the chosen back large on the chosen cloth. */
export function LookStage({ page }: { page: Page }) {
  const { t } = useTranslation();
  const { cardBack } = useSettings();
  const back = t(cardBackNameKey(cardBack));
  const at = places(page, useTextRoom());
  const layers = useLayers(cardBack);
  return (
    <View style={{ width: page.across, height: at.h }}>
      <View pointerEvents="none" style={[styles.at, styles.named, !page.lying && styles.over, boxStyle(at.name)]} {...a11yHidden()}>
        <Text testID="look-name" numberOfLines={1} style={[styles.name, { fontSize: fitSize(back.length, at.name.w, NAME) }]} adjustsFontSizeToFit minimumFontScale={TEXT_FIT_MIN_SCALE}>{back}</Text>
        <Text numberOfLines={2} style={styles.what} adjustsFontSizeToFit minimumFontScale={TEXT_FIT_MIN_SCALE}>{t("profile.lookCardBack")}</Text>
      </View>
      <View testID="look-table" pointerEvents="none" style={StyleSheet.absoluteFill} {...a11yHidden()}>
        {layers.map(({ value, id }) => (
          <Lying key={id} back={value} thrown={id > 0} at={at} />
        ))}
      </View>
      <LookPicker places={at} />
    </View>
  );
}

const styles = StyleSheet.create({
  whole: { flex: 1 },
  at: { position: "absolute" },
  named: { justifyContent: "center" },
  over: { alignItems: "center" },
  name: { fontFamily: Font.display, color: Menu.words },
  what: { ...Type.body, color: Menu.words },
  spot: { overflow: "hidden" },
});
