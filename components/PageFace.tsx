import React, { type ReactNode } from "react";
import { StyleSheet, View } from "react-native";
import type { Page } from "@/components/pageFrame";
import { frameWidth } from "@/components/parts/Frame";
import { JESTER } from "@/components/parts/figureModel";
import { Portrait } from "@/components/parts/Portrait";
import { Spacing } from "@/lib/theme";

/** Whom a page is about, beside its slab: the player, or the jester where there is none yet. */
export function PageFace({ page, name = JESTER, under = 0, children }: { page: Page; name?: string; /** How tall what stands under the portrait is, and the gap over it. */ under?: number; children?: ReactNode }) {
  return (
    <View style={styles.face}>
      <Portrait name={name} w={frameWidth(page, under)} />
      {children}
    </View>
  );
}

const styles = StyleSheet.create({ face: { alignItems: "center", gap: Spacing.wide } });
