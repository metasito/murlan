import { Stack, useGlobalSearchParams, usePathname, useSegments } from "expo-router";
import * as SplashScreen from "expo-splash-screen";
import React, { useEffect, useState } from "react";
import { Platform, StatusBar, StyleSheet, View } from "react-native";
import { ReducedMotionConfig, ReduceMotion } from "react-native-reanimated";
import { useBanner } from "@/context/NotificationContext";
import { AppProviders } from "@/context/AppProviders";
import NotificationBanner from "@/components/NotificationBanner";
import { OfflineBanner } from "@/components/OfflineBanner";
import { Opening } from "@/components/Opening";
import { beginOpening } from "@/components/openingStage";
import { isTableRoute } from "@/components/tableFrame";
import { returnPathFor, standsAt } from "@/lib/authRedirect";
import { SCREENS, STILL_SCREENS, useLandscapeApp, zoomedScreen } from "@/lib/device/orientation";
import { followAgeSignal } from "@/lib/device/ageSignal";
import { installTurnedCoordinates } from "@/lib/device/turned";
import { followInviteTaps } from "@/lib/device/inviteTaps";
import { initLocale } from "@/lib/i18n";
import { useFonts } from "expo-font";
import { APP_FONTS } from "@/lib/device/fonts";
import { installKeyStyles } from "@/components/parts/keyInput";
import { installGlobalErrorHandlers, setCurrentScreen } from "@/lib/errorReporting";
import { backgroundMusic, startFeedback } from "@/lib/device/feedback";
import { startServiceWorker } from "@/lib/device/serviceWorker";
import type { TrackId } from "@/lib/device/musicTracks";
import { flownScreen, onlineScreen, tableScreen } from "@/components/rooms/flightPlan";
import { UpdateRequired } from "@/components/UpdateRequired";
import { DIAGNOSTICS } from "@/lib/diagnostics";
import { captureEnabled } from "@/lib/captureRoute";
import { usePrefersReducedMotion } from "@/lib/accessibility";
import "@/lib/e2eConfig";

SplashScreen.preventAutoHideAsync();
installTurnedCoordinates();

/**
 * Which loop belongs to a screen. Both are the same composition, so a
 * change of screen is a change of arrangement rather than a change of music —
 * which is the whole reason one composition was chosen over four (#163).
 *
 * The two game screens both resolve to /game: the `(online)` group is not part
 * of the path, and an online hand should sound like an offline one anyway.
 */
function trackForRoute(pathname: string): TrackId {
  if (isTableRoute(pathname)) return "hand";
  return "menu";
}

const BenchAutostart: () => null =
  // eslint-disable-next-line @typescript-eslint/no-require-imports -- a static import would ship the bench
  process.env.EXPO_PUBLIC_DIAGNOSTICS === "1" ? require("@/lib/diagnostics/BenchAutostart").BenchAutostart : () => null;

export function RootLayoutNav() {
  const { notification, dismissNotification } = useBanner();
  const pathname = usePathname();
  const over = isTableRoute(pathname) ? "table" : "name";
  const reduceMotion = usePrefersReducedMotion();
  const [opens] = useState(() => beginOpening(pathname));
  useLandscapeApp();

  // The reporter is a plain module, so the route reaches it by being pushed
  // rather than read — a crash in a timer has no hook to call.
  useEffect(() => setCurrentScreen(pathname), [pathname]);
  const here = returnPathFor(useSegments(), useGlobalSearchParams());
  useEffect(() => standsAt(here), [here]);
  useEffect(() => followInviteTaps(), []);
  useEffect(() => followAgeSignal(), []);

  // Keyed on the route's track rather than the route itself: several screens
  // share one track (trackForRoute), and backgroundMusic is a no-op for the
  // track already playing. Restarting it after the app returns is the engine's
  // own concern (lib/device/audioEngine.ts), not this route effect's.
  const track = trackForRoute(pathname);
  const benchOwnsAudio = DIAGNOSTICS && pathname === "/bench";
  useEffect(() => {
    if (!benchOwnsAudio) backgroundMusic(track);
  }, [track, benchOwnsAudio]);

  return (
    <View style={{ flex: 1 }}>
      {/* Reanimated reads only the OS flag for every animation left at ReduceMotion.System. */}
      <ReducedMotionConfig mode={reduceMotion ? ReduceMotion.Always : ReduceMotion.Never} />
      {/* iOS has it from app.json (ADR-0034). Android draws its clock over the page, and takes 24 points off the table's height. */}
      <StatusBar hidden />
      <Stack screenOptions={reduceMotion ? STILL_SCREENS : SCREENS} screenLayout={zoomedScreen}>
        <Stack.Screen name="index" />
        <Stack.Screen name="lobby" options={flownScreen} />
        <Stack.Screen name="rules" />
        <Stack.Screen name="tutorial" />
        <Stack.Screen name="auth" />
        <Stack.Screen name="profile" />
        <Stack.Screen name="settings" />
        <Stack.Screen name="(online)" options={onlineScreen} />
        <Stack.Screen name="join/[code]" />
        <Stack.Screen name="game" options={tableScreen} />
        {/* The iOS capture harness (app/capture.tsx). Registered only in a
            development or e2e build: the screen refuses to render in a production one
            either way, and a route a player can reach and be shown nothing on
            is worse than no route.

            `Protected` rather than `{__DEV__ && …}`: expo-router walks these
            with `Children.forEach`, which does not skip a falsy child, so a
            `false` — or a `null` — arrives here as a child that is not a
            Screen and every production render warns about it. */}
        <Stack.Protected guard={captureEnabled()}>
          <Stack.Screen name="capture" />
        </Stack.Protected>
        <Stack.Protected guard={DIAGNOSTICS}>
          <Stack.Screen name="bench" />
        </Stack.Protected>
      </Stack>
      {opens && <Opening />}
      <NotificationBanner
        notification={notification}
        onDismiss={dismissNotification}
        over={over}
      />
      <OfflineBanner over={over} />
      <UpdateRequired />
      <BenchAutostart />
      {/* Which screen a device gallery photographs (tools/ci/gallery.mjs): large enough for a device driver to count as on screen. */}
      {captureEnabled() && <View testID={`at-${pathname}`} style={styles.at} />}
    </View>
  );
}

const styles = StyleSheet.create({ at: { position: "absolute", top: 0, left: 0, width: 2, height: 2, pointerEvents: "none" } });

export default function RootLayout() {
  const [fontsLoaded, fontError] = useFonts(APP_FONTS);
  const [localeReady, setLocaleReady] = React.useState(false);

  useEffect(() => {
    initLocale().finally(() => setLocaleReady(true));
  }, []);

  // On web this binds listeners only — the AudioContext is built inside the
  // gesture they catch. Here rather than on the game screen so the tap that
  // opens a menu already counts.
  useEffect(() => {
    void startFeedback();
  }, []);

  // A React error boundary sees render, lifecycle and commit errors and nothing
  // else. Rejected promises, socket callbacks and timers throw past it.
  useEffect(installGlobalErrorHandlers, []);
  useEffect(installKeyStyles, []);
  useEffect(startServiceWorker, []);

  useEffect(() => {
    if ((fontsLoaded || fontError) && localeReady) {
      SplashScreen.hideAsync();
    }
  }, [fontsLoaded, fontError, localeReady]);

  // The tree renders before the fonts resolve: on web nothing covers the wait
  // (dist/index.html is an empty #root), so blocking here is a blank page for
  // the whole download. Text paints in the fallback face and swaps when the
  // TTFs land. Native draws no text twice for that: what was set before the
  // fonts keeps the system's face, so it waits, behind the splash.
  if (!localeReady || (Platform.OS !== "web" && !fontsLoaded && !fontError)) return null;

  return (
    <AppProviders>
      <RootLayoutNav />
    </AppProviders>
  );
}
