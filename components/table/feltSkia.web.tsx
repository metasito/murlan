// CanvasKit stays out of the web first load (docs/BUNDLE.md): the boundary that loads it is its
// own chunk, mounted a frame after the table has painted, and the fallback holds the felt until
// Skia has drawn — or for good, where WebGL is drawn on the CPU.
import { Component, lazy, Suspense, useEffect, useState, useSyncExternalStore, type ComponentType, type ReactNode } from "react";
import { StyleSheet, View } from "react-native";
import Animated, { useAnimatedStyle } from "react-native-reanimated";
import { drawsOnGpu } from "./drawsOnGpu";
import { FeltFallback } from "./feltFallback";
import { canvasKitStatus, onCanvasKitStatus, setCanvasKitStatus } from "./canvasKitState";
import type { FeltProps } from "./feltReady";
import { levelShade } from "./feltShader";

const NoSkia = () => null;

/** A piece of the Skia chunk once CanvasKit has loaded, and nothing where it cannot. */
export function skiaPiece<P>(pick: (m: typeof import("./feltSkiaBoundary")) => ComponentType<P>) {
  return lazy(async (): Promise<{ default: ComponentType<P> }> => {
    const m = await import("./feltSkiaBoundary");
    return { default: (await m.canvasKitLoadsAtMount()) ? pick(m) : NoSkia };
  });
}

const SkiaFelt = skiaPiece((m) => m.default);

/** When the Skia chunk itself cannot load, the fallback felt stays and the table plays on. */
export class SkiaLoadFailed extends Component<{ children: ReactNode; onFail?: () => void }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  componentDidCatch() {
    this.props.onFail?.();
  }
  render() {
    return this.state.failed ? null : this.props.children;
  }
}

export function Felt({ rig, stops, pool, ready, onReady, cards }: FeltProps) {
  // CanvasKit already loaded at mount: Skia mounts at once over a flat field in the felt's middle stop (the pool's centre is its brightest), and no fallback context is made unless a load later fails.
  const status = useSyncExternalStore(onCanvasKitStatus, canvasKitStatus);
  const [warm] = useState(() => status === "loaded" && drawsOnGpu());
  const bare = warm && status !== "failed";
  const [skia, setSkia] = useState<boolean | null>(warm || null);
  const shadeStyle = useAnimatedStyle(() => ({ opacity: levelShade(rig.lamp.value.level) }));

  useEffect(() => {
    if (warm) return;
    const id = requestAnimationFrame(() => setSkia(drawsOnGpu()));
    return () => cancelAnimationFrame(id);
  }, [warm]);

  // The fallback lights the lamp's target, not its sway: nothing on it is left for the rig to step at rest.
  const stays = skia === false || status === "failed";
  const ends = rig.tracks?.ends;
  useEffect(() => {
    if (!stays || !ends) return;
    ends.set(-1);
    return () => ends.set(0);
  }, [stays, ends]);

  return (
    <View style={StyleSheet.absoluteFill} pointerEvents="none">
      {!ready && bare && <View testID="felt-flat" style={[StyleSheet.absoluteFill, { backgroundColor: stops[2] }]} />}
      {!ready && !bare && <FeltFallback stops={stops} pool={pool} sx={rig.sx} sy={rig.sy} />}
      {!ready && !bare && <Animated.View testID="felt-level-shade" style={[StyleSheet.absoluteFill, styles.shade, shadeStyle]} />}
      {skia && (
        <SkiaLoadFailed onFail={() => setCanvasKitStatus("failed")}>
          <Suspense fallback={null}>
            <SkiaFelt lamp={rig.lamp} now={rig.now} tracks={rig.tracks} sx={rig.sx} sy={rig.sy} stops={stops} onReady={onReady} cards={cards} />
          </Suspense>
        </SkiaLoadFailed>
      )}
    </View>
  );
}

const styles = StyleSheet.create({ shade: { backgroundColor: "black" } });
