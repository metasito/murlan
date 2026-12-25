import React, { useEffect, useRef, useState, type ReactElement, type ReactNode } from "react";
import { ScrollView, StyleSheet, View, type ScrollViewInstance } from "react-native";
import { FIGURE_APART } from "@/components/FriendFigure";
import { IconButton } from "@/components/IconButton";
import { usePage } from "@/components/pageFrame";
import { usePrefersReducedMotion } from "@/lib/accessibility";
import { useTranslation } from "@/lib/i18n";
import { TOUCH_TARGET_MIN } from "@/lib/theme";

/** More figures than stand abreast: a page of them at a time, always whole ones, with the way to the next in the page's own margins. */
export function PagedRow({ w, abreast, rows = 1, apart = 0, middle, children }: { w: number; abreast: number; /** How many rows a page has, each read to its end before the next, and what is between them. */ rows?: 1 | 2; apart?: number; /** The height the keys stand at, from the row's upper edge. */ middle: number; /** A fragment of them. */ children: ReactElement<{ children: ReactNode }> }) {
  const { t } = useTranslation();
  const { left, right } = usePage();
  const reduceMotion = usePrefersReducedMotion();
  const row = useRef<ScrollViewInstance>(null);
  const [seen, setSeen] = useState(0);
  const [at, setAt] = useState(0);
  const figures = React.Children.toArray(children.props.children);
  const step = w + FIGURE_APART;
  const page = rows * abreast;
  // On two rows a page is always whole, so that nobody is read twice.
  const across = rows === 1 ? figures.length : Math.ceil(figures.length / page) * abreast;
  const stands = (column: number) => Array.from({ length: rows }, (_, row) => figures[Math.floor(column / abreast) * page + row * abreast + (column % abreast)]);
  const last = Math.max(0, across - abreast);
  const here = Math.min(at, last);
  // A window that changes size keeps its place in the row, at the edge of a figure as before.
  const place = useRef(0);
  useEffect(() => {
    place.current = here;
  });
  useEffect(() => row.current?.scrollTo({ x: place.current * step, animated: false }), [step]);
  const upTo = Math.max(here, seen) + 2 * abreast;
  const turn = (by: 1 | -1) => row.current?.scrollTo({ x: Math.max(0, Math.min(last, here + by * abreast)) * step, animated: !reduceMotion });
  const key = (by: 1 | -1) => (
    <View style={[styles.key, rows === 1 ? { top: middle - TOUCH_TARGET_MIN / 2 } : styles.half, by < 0 ? { left: -(left + TOUCH_TARGET_MIN) / 2 } : { right: -(right + TOUCH_TARGET_MIN) / 2 }]}>
      <IconButton name={by < 0 ? "chevron-back-outline" : "chevron-forward-outline"} label={t(by < 0 ? "friends.pageBackA11yLabel" : "friends.pageOnA11yLabel")} disabled={by < 0 ? here === 0 : here === last} onPress={() => turn(by)} />
    </View>
  );
  return (
    <View>
      <ScrollView
        ref={row}
        horizontal
        pagingEnabled
        showsHorizontalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        scrollEventThrottle={16}
        onScroll={(e) => {
          const now = Math.round(e.nativeEvent.contentOffset.x / step);
          setAt(now);
          setSeen((most) => Math.max(most, now));
        }}
        style={[styles.row, { width: abreast * step }]}
        testID="paged-row"
      >
        {Array.from({ length: across }, (_, column) => {
          const pair = stands(column);
          return (
            <View key={React.isValidElement(pair[0]) ? pair[0].key : column} style={[styles.place, { width: step, gap: apart }]}>{column < upTo && pair}</View>
          );
        })}
      </ScrollView>
      {key(-1)}
      {key(1)}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexGrow: 0, alignSelf: "flex-start", marginLeft: -FIGURE_APART / 2 },
  place: { paddingHorizontal: FIGURE_APART / 2 },
  key: { position: "absolute" },
  half: { top: "50%", marginTop: -TOUCH_TARGET_MIN / 2 },
});
