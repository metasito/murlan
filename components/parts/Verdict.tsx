import React from "react";
import { StyleSheet, View } from "react-native";
import Ionicons from "@expo/vector-icons/Ionicons";
import { a11yHidden } from "@/lib/a11y";
import { Colors, Enamel, IconSize } from "@/lib/theme";

const DISC = 24;

/** How a thing went, before the words that say it: ivory on a disc of gold where it is right, of red where it is not. */
export function Verdict({ right }: { right: boolean }) {
  return (
    <View style={[styles.disc, right ? styles.right : styles.wrong]} {...a11yHidden()}>
      <Ionicons name={right ? "checkmark-outline" : "close-outline"} size={IconSize.s} color={Enamel.ivory.lit} {...a11yHidden()} />
    </View>
  );
}

const styles = StyleSheet.create({
  disc: { width: DISC, height: DISC, borderRadius: DISC / 2, alignItems: "center", justifyContent: "center" },
  right: { backgroundColor: Enamel.gold.side },
  wrong: { backgroundColor: Colors.danger },
});
