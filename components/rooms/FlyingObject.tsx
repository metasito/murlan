import React from "react";
import { StyleSheet } from "react-native";
import { Picture } from "@/components/parts/Picture";
import Animated, { useAnimatedStyle } from "react-native-reanimated";
import { CARD_TALL, cardPose, nearestFront, placesBehind, type HomeLayout } from "@/components/homeCardField";
import { WAYS_TO_PLAY, type HomeMode } from "@/components/homeMenuModel";
import { MODE_OBJECT, OBJECT_ON_CARD } from "@/components/ModeObject";
import { beatAt, type Flight } from "@/components/parts/camera";
import { FRAME_PERSPECTIVE } from "@/components/parts/frameModel";
import { useOrientedWindow } from "@/lib/device/orientation";
import { onePlane } from "@/lib/onePlane";
import { along, mix } from "@/lib/timeline/easing";
import { evenly } from "@/lib/evenly";

/** How large it is when the camera is at its surface, and how much of the way in it is gone by. */
const GROWN = 2.5;
const GONE = { from: 0.3, to: 0.72 };

/** The thing on home's front card, flown into: it comes at the camera and opens where the room's own things come out of it. */
export function FlyingObject({ mode, home, flight }: { mode: HomeMode; home: HomeLayout; flight: Flight }) {
  const { width, height } = useOrientedWindow();
  const { w, places, arc } = home.cards;
  const index = WAYS_TO_PLAY.indexOf(mode);
  const { box, size } = OBJECT_ON_CARD[mode];
  const h = w * CARD_TALL;
  const lean = Math.tan((places[0].ry * Math.PI) / 180) * 0.06 * w;
  const coming = useAnimatedStyle(() => {
    const e = beatAt("dolly", flight.clock.get(), flight.heading.get());
    const behind = flight.turn ? placesBehind(index, flight.turn.get()) : 0;
    const start = cardPose({ places, arc }, behind);
    return {
      opacity: nearestFront(behind) ? 1 - along(e, GONE.from, GONE.to) : 0,
      transform: onePlane([
        { translateX: mix(start.x, width / 2, e * 0.7) - w / 2 },
        { translateY: mix(start.y, height / 2, e * 0.7) - h / 2 },
        { perspective: w * FRAME_PERSPECTIVE },
        { rotateY: `${start.ry * (1 - e)}deg` },
        { rotateZ: `${e * 12}deg` },
        { scale: start.scale * mix(1, GROWN, e) },
      ]),
    };
  });
  return (
    <Animated.View pointerEvents="none" style={[styles.object, { width: w, height: h }, coming]}>
      <Animated.View style={{ width: w, height: h, transform: [{ translateX: -lean }, ...evenly(size)] }}>
        <Picture source={MODE_OBJECT[mode]()} style={{ position: "absolute", left: box[0] * w, top: box[1] * w, width: box[2] * w, height: box[3] * w }} />
      </Animated.View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  object: { position: "absolute", left: 0, top: 0 },
});
