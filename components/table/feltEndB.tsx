// End B of the settled felt, on web: a 2D canvas over the Skia felt, filled once from it, whose opacity a
// compositor animation carries along the lamp's sway. The Skia canvas keeps end A and draws nothing while
// the table rests (rule 51); docs/adr/0020-the-table-at-rest-plays-precomputed-tracks.md.
import { useLayoutEffect, useRef, useState } from "react";
import { StyleSheet } from "react-native";
import Animated, { useAnimatedReaction } from "react-native-reanimated";
import { scheduleOnRN } from "react-native-worklets";
import { usePrefersReducedMotion } from "@/lib/accessibility";
import { E2E_FAST, e2eMeasure } from "@/lib/e2eConfig";
import { ambientHold, useAmbient } from "@/lib/motion";
import type { EndsProps } from "./feltCanvas";
import { endTrack, isRested, QUIET_MS, type EndTrack } from "./restEnds";
import { useAmbientTrack } from "./useAmbientTrack";

function copyOf(host: unknown, into: HTMLCanvasElement): boolean {
  const from = (host as HTMLElement | null)?.querySelector("canvas");
  if (!from || from.width === 0 || from.height === 0) return false;
  if (into.width !== from.width || into.height !== from.height) {
    into.width = from.width;
    into.height = from.height;
  }
  // The felt's drawing buffer is display-p3 (SkiaPictureView.web.js): a 2D canvas in sRGB would convert it.
  const context = into.getContext("2d", { colorSpace: "display-p3" }) ?? into.getContext("2d");
  if (!context) return false;
  context.drawImage(from, 0, 0);
  return true;
}

const bakedAt = (tracks: EndsProps["tracks"]): EndTrack => {
  const s = tracks.rig.now();
  return e2eMeasure("end-b-bake", () => endTrack(s.ph, s.t, ambientHold?.(1)));
};

export function EndB({ lamp, tracks, settle, content, side, host, canvas: skia }: EndsProps) {
  const reduceMotion = usePrefersReducedMotion();
  const [steady, setSteady] = useState(false);
  const [quiet, setQuiet] = useState(false);
  const [playing, setPlaying] = useState<EndTrack | null>(null);
  const layer = useRef<HTMLCanvasElement>(null);
  const quietTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  // In the frame the table stops being at rest: the overlay is stale from then, and a passive cleanup would leave it a frame over the live felt.
  const [hide] = useState(() => () => {
    if (layer.current) layer.current.style.visibility = "hidden";
    side.set(0);
  });

  useAnimatedReaction(
    () => isRested(lamp.value) && settle.value === 0,
    (now, before) => {
      if (now === before) return;
      if (!now) scheduleOnRN(hide);
      scheduleOnRN(setSteady, now);
    },
  );

  const [onContent] = useState(() => () => {
    hide();
    setQuiet(false);
    if (quietTimer.current) clearTimeout(quietTimer.current);
    quietTimer.current = setTimeout(() => setQuiet(true), QUIET_MS);
  });
  useAnimatedReaction(
    () => content.value,
    (now, before) => {
      if (before !== null && now !== before) scheduleOnRN(onContent);
    },
  );
  useLayoutEffect(() => {
    onContent();
    return () => {
      if (quietTimer.current) clearTimeout(quietTimer.current);
    };
  }, [onContent]);

  const engaged = steady && quiet && !reduceMotion;
  const copied = useRef(false);
  useLayoutEffect(() => {
    if (!engaged) return;
    copied.current = false;
    const first = () => setPlaying(bakedAt(tracks));
    first();
    return () => {
      hide();
      setPlaying(null);
    };
  }, [engaged, tracks, hide]);

  // A table whose animation never starts shows no layer and draws live (rule 51 catches the cost), rather than waiting for it every frame.
  const giveUp = () => {
    setPlaying(null);
    hide();
  };
  // The felt draws from a shared value through a mapper run and a redraw, each a microtask of its own, and an unpresented drawing buffer reads back blank: so end B is drawn now, by hand, before the copy, and end A drawn back by the redraw the write queues. Never presented.
  const copyOnce = () => {
    const canvas = layer.current;
    if (copied.current || !canvas || !isRested(lamp.get())) return;
    copied.current = true;
    const mapperRun = (globalThis as { __mapperRun?: unknown }).__mapperRun;
    if (typeof mapperRun !== "function") return giveUp();
    side.set(1);
    mapperRun();
    skia.current?.makeImageSnapshot()?.dispose();
    if (copyOf(host.current, canvas)) {
      canvas.style.visibility = "visible";
      side.set(-1);
    } else side.set(0);
  };
  useAmbientTrack(() => (layer.current?.parentElement ? [layer.current.parentElement] : []), playing, tracks, { onRebake: () => setPlaying(bakedAt(tracks)), onGiveUp: giveUp, onStart: copyOnce });

  const style = useAmbient(playing);
  return (
    <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, style]}>
      <canvas ref={layer} data-testid="felt-end-b" data-track-t={E2E_FAST ? playing?.t : undefined} style={{ visibility: "hidden", width: "100%", height: "100%" }} />
    </Animated.View>
  );
}
