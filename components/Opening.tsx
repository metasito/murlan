import React, { useEffect, useRef, useState } from "react";
import { Image, Platform, StyleSheet, View } from "react-native";
import { usePathname, useSegments } from "expo-router";
import Animated, { ReduceMotion, useAnimatedStyle, withTiming } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { scheduleOnRN } from "react-native-worklets";
import { homeLayout } from "@/components/homeCardField";
import { OPENING_ART, openingChunk } from "@/components/openingChunk";
import { wordBox } from "@/components/openingPlace";
import { openingOver, opensAt, setOpeningStage, useOpening } from "@/components/openingStage";
import { LOGO } from "@/components/Wordmark";
import { a11yHidden } from "@/lib/a11y";
import { usePrefersReducedMotion } from "@/lib/accessibility";
import { event } from "@/lib/device/feedback";
import { useOrientedWindow, WindowZoom } from "@/lib/device/orientation";
import { useOwnedValue } from "@/lib/motion";
import { preloadAfter } from "@/lib/chunk";
import { fetchPicture } from "@/lib/pictures";
import { smallOnesIn } from "@/lib/sharp";
import { readStoredSettings } from "@/lib/storedSettings";
import { Layer, Menu, Motion } from "@/lib/theme";
import { tutorialSeen } from "@/lib/tutorialSeen";

type Film = Awaited<ReturnType<typeof openingChunk>>["OpeningFilm"];

/** The logo stands this long for its film, which a slow line brings well within it: past it the film is not coming. */
const LOAD_MS = 5000;
/** public/index.html shows the still word until the app draws, so on the web the film takes over from there. */
const STANDING = Platform.OS === "web";
const WORD = { uri: "/word.webp" };

// As the app is read, ahead of home's own pictures: the film waits for its sheet, and home for the logo it lands on.
if (STANDING && opensAt(window.location.pathname)) {
  void openingChunk().catch(() => {});
  void fetchPicture(OPENING_ART).then(() => smallOnesIn(LOGO));
  preloadAfter(openingOver());
}

function OpeningStageView() {
  const size = useOrientedWindow();
  const layout = homeLayout(size, useSafeAreaInsets());
  // The online group's lobby answers to "/" as well.
  const path = usePathname();
  const [group] = useSegments();
  const home = path === "/" && group === undefined;
  const reduceMotion = usePrefersReducedMotion();
  const { stage, room } = useOpening();
  const [film, setFilm] = useState<{ Film: Film; whole: boolean } | null>(null);
  const [ready, setReady] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [gone, setGone] = useState(false);
  const shown = useOwnedValue(1);
  const fade = useAnimatedStyle(() => ({ opacity: shown.get() }));
  const mark = useOwnedValue(1);
  const still = useAnimatedStyle(() => ({ opacity: mark.get() }));

  // As it was when the film began: a logo already on its way would turn back over the screen the player went to.
  const [flies, setFlies] = useState(home);
  const ending = useRef(false);

  const uncovered = (sounds: boolean) => {
    setGone(true);
    if (sounds && home && !reduceMotion) event([{ kind: "opening" }]);
  };
  /** Never at once: home draws its own logo a frame after it is told to, and there would be none till then. */
  const fadeAway = (duration: number, sounds: boolean) =>
    shown.set(
      withTiming(0, { duration, reduceMotion: ReduceMotion.Never }, (faded) => {
        if (faded) scheduleOnRN(uncovered, sounds);
      })
    );
  /** `stays`: the player is on home, and not on the way to another screen. */
  const leave = (stays: boolean) => {
    if (ending.current) return;
    ending.current = true;
    if (stage === "covered") setFlies(false);
    setOpeningStage("done");
    // The logo first, so it is never seen over the screen that comes up.
    mark.set(
      withTiming(0, { duration: Motion.duration.tap, reduceMotion: ReduceMotion.Never }, (finished) => {
        if (!finished) return;
        scheduleOnRN(fadeAway, Motion.duration.shift, stays);
      })
    );
  };
  const latest = useRef(leave);
  useEffect(() => {
    latest.current = leave;
  });

  // Home says `done` as its camera sets off (app/index.tsx), long before the route changes.
  const leftHome = !home || stage === "done";
  useEffect(() => {
    if (leftHome) latest.current(false);
  }, [leftHome]);

  const deadline = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => {
    let live = true;
    const giveUp = () => {
      if (live) latest.current(true);
      live = false;
    };
    deadline.current = setTimeout(giveUp, LOAD_MS);
    const reads = Promise.all([tutorialSeen(null), readStoredSettings()]);
    // Apart from the film: a player who asked for less motion has none to wait for.
    reads.then(() => live && setReady(true), giveUp);
    Promise.all([openingChunk(), reads]).then(([{ OpeningFilm }, [played]]) => {
      if (live) setFilm({ Film: OpeningFilm, whole: !STANDING && !played });
    }, giveUp);
    return () => {
      live = false;
      clearTimeout(deadline.current);
    };
  }, []);
  useEffect(() => {
    if (ready && reduceMotion) latest.current(true);
  }, [ready, reduceMotion]);

  const covered = stage === "covered";
  useEffect(() => {
    if (Platform.OS !== "web" || !covered) return;
    const skip = () => latest.current(true);
    window.addEventListener("keydown", skip);
    return () => window.removeEventListener("keydown", skip);
  }, [covered]);

  if (gone) return null;
  return (
    <Animated.View
      testID="opening"
      pointerEvents={covered ? "auto" : "none"}
      onStartShouldSetResponder={() => true}
      onResponderRelease={() => leave(true)}
      style={[styles.whole, fade]}
      {...a11yHidden()}
    >
      {!playing && (
        <View style={[styles.whole, styles.night]}>
          {STANDING && (
            <Animated.View style={[{ position: "absolute", ...wordBox(size) }, still]}>
              <Image testID="opening-word" source={WORD} resizeMode="stretch" fadeDuration={0} style={styles.whole} />
            </Animated.View>
          )}
        </View>
      )}
      {film && (
        <film.Film
          whole={film.whole}
          standing={STANDING}
          flies={flies}
          mark={mark}
          room={room}
          layout={layout}
          onStart={() => {
            clearTimeout(deadline.current);
            setPlaying(true);
          }}
          onReveal={() => {
            if (stage === "covered") setOpeningStage("reveal");
          }}
          onEnd={() => {
            if (ending.current) return;
            ending.current = true;
            setOpeningStage("done");
            fadeAway(Motion.duration.flash, true);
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
  night: { backgroundColor: Menu.night },
  over: { zIndex: Layer.clock, pointerEvents: "box-none" },
});
