import type { ReactElement } from "react";
import { StyleSheet } from "react-native";
import { Canvas, Circle, useClock } from "@shopify/react-native-skia";
import { useDerivedValue } from "react-native-reanimated";

const DOT = 8;

/** A dot drawn anew at every frame. The app's frame loop never sees a screen that falls behind; a canvas does, since it waits for the screen to give a drawable back. */
export function ScreenPace(): ReactElement | null {
  const clock = useClock();
  const opacity = useDerivedValue(() => (clock.value % 1000) / 1000);
  return (
    <Canvas style={styles.dot} pointerEvents="none">
      <Circle cx={DOT / 2} cy={DOT / 2} r={DOT / 2} color="white" opacity={opacity} />
    </Canvas>
  );
}

const styles = StyleSheet.create({ dot: { position: "absolute", left: 0, top: 0, width: DOT, height: DOT } });
