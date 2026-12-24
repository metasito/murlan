import React, { useEffect, useRef, useState } from "react";
import { Platform, StyleSheet, View } from "react-native";
import { LinearGradient } from "expo-linear-gradient";
import { usePathname } from "expo-router";
import Animated, { ReduceMotion, useAnimatedStyle, withTiming } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { scheduleOnRN } from "react-native-worklets";
import { homeLayout } from "@/components/homeCardField";
import { openingChunk } from "@/components/openingChunk";
import { setOpeningStage, useOpening } from "@/components/openingStage";
import { Wordmark } from "@/components/Wordmark";
import { a11yHidden } from "@/lib/a11y";
import { usePrefersReducedMotion } from "@/lib/accessibility";
import { useOrientedWindow, WindowZoom } from "@/lib/device/orientation";
import { useOwnedValue } from "@/lib/motion";
import { readStoredSettings } from "@/lib/storedSettings";
import { Layer, Menu, Motion } from "@/lib/theme";
import { tutorialSeen } from "@/lib/tutorialSeen";

type Film = Awaited<ReturnType<typeof openingChunk>>["OpeningFilm"];

/** Home is not kept from a player longer than this by a film that has not arrived. */
const LOAD_MS = 800;
const GROUND = [Menu.nightLit, Menu.night] as const;

function OpeningStageView() {
  const layout = homeLayout(useOrientedWindow(), useSafeAreaInsets());
  const home = usePathname() === "/";
  const reduceMotion = usePrefersReducedMotion();
  const { stage, room } = useOpening();
  const [film, setFilm] = useState<{ Film: Film; whole: boolean } | null>(null);
  const [ready, setReady] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [gone, setGone] = useState(false);
  const shown = useOwnedValue(1);
  const fade = useAnimatedStyle(() => ({ opacity: shown.get() }));

  const leave = () => {
    setOpeningStage("done");
    shown.set(
      withTiming(0, { duration: Motion.duration.shift, reduceMotion: ReduceMotion.Never }, (finished) => {
        if (finished) scheduleOnRN(setGone, true);
      })
    );
  };
  const latest = useRef(leave);
  useEffect(() => {
    latest.current = leave;
  });

  const deadline = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => {
    let live = true;
    const giveUp = () => {
      if (live) latest.current();
      live = false;
    };
    deadline.current = setTimeout(giveUp, LOAD_MS);
    Promise.all([openingChunk(), tutorialSeen(null), readStoredSettings()]).then(([{ OpeningFilm }, played]) => {
      if (!live) return;
      setFilm({ Film: OpeningFilm, whole: !played });
      setReady(true);
    }, giveUp);
    return () => {
      live = false;
      clearTimeout(deadline.current);
    };
  }, []);
  useEffect(() => {
    if (ready && reduceMotion) latest.current();
  }, [ready, reduceMotion]);

  const covered = stage === "covered";
  useEffect(() => {
    if (Platform.OS !== "web" || !covered) return;
    const skip = () => latest.current();
    window.addEventListener("keydown", skip);
    return () => window.removeEventListener("keydown", skip);
  }, [covered]);

  if (gone) return null;
  return (
    <Animated.View
      testID="opening"
      pointerEvents={covered ? "auto" : "none"}
      onStartShouldSetResponder={() => true}
      onResponderRelease={leave}
      style={[styles.whole, fade]}
      {...a11yHidden()}
    >
      {!playing && (
        <>
          <LinearGradient colors={GROUND} style={styles.whole} />
          {/* The page's own placeholder shows the logo here until the app draws. */}
          {Platform.OS === "web" && (
            <View style={{ position: "absolute", left: layout.logo.x, top: layout.logo.y }}>
              <Wordmark width={layout.logo.w} />
            </View>
          )}
        </>
      )}
      {film && (
        <film.Film
          whole={film.whole}
          room={room}
          layout={layout}
          onStart={() => {
            clearTimeout(deadline.current);
            setPlaying(true);
          }}
          onReveal={() => (home ? setOpeningStage("reveal") : leave())}
          onEnd={() => {
            if (!home) return;
            setOpeningStage("done");
            setGone(true);
          }}
        />
      )}
    </Animated.View>
  );
}

/** The logo's entrance over whatever the app starts on. A tap or a key ends it, and nothing under it waits for it. */
export const Opening = () => (
  <View style={[styles.whole, styles.over]}>
    <WindowZoom>
      <OpeningStageView />
    </WindowZoom>
  </View>
);

const styles = StyleSheet.create({
  whole: StyleSheet.absoluteFill,
  over: { zIndex: Layer.clock, pointerEvents: "box-none" },
});
