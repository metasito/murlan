import React, { useEffect, useRef, useState, type ReactElement, type ReactNode } from "react";
import { ScrollView, StyleSheet, View, type ScrollViewInstance } from "react-native";
import { IconButton } from "@/components/IconButton";
import { usePage } from "@/components/pageFrame";
import { usePrefersReducedMotion } from "@/lib/accessibility";
import { useTranslation } from "@/lib/i18n";
import { TOUCH_TARGET_MIN } from "@/lib/theme";

/** More figures than stand abreast: a page of them at a time, always whole ones, with the way to the next in the page's own margins. */
export function PagedRow({ w, h, abreast, between, rows, apart, middle, children }: { /** The room of one figure. */ w: number; h: number; abreast: number; /** From one to the next. */ between: number; /** How many rows a page has, each read to its end before the next, and what is between them. */ rows: 1 | 2; apart: number; /** The height the keys stand at beside a single row, from its upper edge. */ middle: number; /** A fragment of them. */ children: ReactElement<{ children: ReactNode }> }) {
  const { t } = useTranslation();
  const { left, right } = usePage();
  const reduceMotion = usePrefersReducedMotion();
  const row = useRef<ScrollViewInstance>(null);
  const [seen, setSeen] = useState(0);
  const [at, setAt] = useState(0);
  const figures = React.Children.toArray(children.props.children);
  const step = w + between;
  const page = rows * abreast;
  // On two rows a page is always whole, so that nobody is read twice.
  const across = rows === 1 ? figures.length : Math.ceil(figures.length / page) * abreast;
  // What the row snaps to: a figure, or a whole page, which holds its rows one after the other as they are read.
  const span = rows === 1 ? 1 : abreast;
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
        style={[styles.row, { width: abreast * step, marginLeft: -between / 2 }]}
        testID="paged-row"
      >
        {Array.from({ length: across / span }, (_, block) => {
          const held = figures.slice(block * rows * span, (block + 1) * rows * span);
          return (
            <View key={React.isValidElement(held[0]) ? held[0].key : block} style={{ width: span * step, gap: apart }}>
              {block * span < upTo &&
                Array.from({ length: rows }, (_, line) => (
                  <View key={line} style={[styles.line, { height: h }]}>
                    {held.slice(line * span, (line + 1) * span).map((figure, i) => (
                      <View key={React.isValidElement(figure) ? figure.key : i} style={[styles.place, { width: step, paddingHorizontal: between / 2 }]}>{figure}</View>
                    ))}
                  </View>
                ))}
            </View>
          );
        })}
      </ScrollView>
      {key(-1)}
      {key(1)}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexGrow: 0, alignSelf: "flex-start" },
  // A row hands its height on, so a key at the foot stands in line with the rest.
  place: { flexDirection: "row" },
  line: { flexDirection: "row" },
  key: { position: "absolute" },
  half: { top: "50%", marginTop: -TOUCH_TARGET_MIN / 2 },
});
