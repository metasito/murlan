import type { ReactNode } from "react";
import { StyleSheet, View } from "react-native";
import type { HomeMode } from "@/components/homeMenuModel";
import { MenuLayout } from "@/components/MenuLayout";
import { usePage } from "@/components/pageFrame";
import { ScreenHeader } from "@/components/ScreenHeader";

/** Past the ledges on either side of the room's floor. */
const WELL_SIDE = 56;

/** A page that has nothing of its own to show yet, or cannot: its title, the way back, and what is to be said in the middle of the room. */
export function PageShell({ title, backLabel, onBack, room, children }: { title: string; backLabel?: string; onBack?: () => void; room?: HomeMode; children: ReactNode }) {
  const { lying, h } = usePage();
  return (
    <MenuLayout room={room} header={<ScreenHeader title={title} backLabel={backLabel} onBack={onBack} />} open>
      <View style={[styles.said, lying && styles.inWell, { minHeight: h }]}>{children}</View>
    </MenuLayout>
  );
}

const styles = StyleSheet.create({ said: { justifyContent: "center" }, inWell: { paddingHorizontal: WELL_SIDE } });
