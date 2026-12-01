import { StyleSheet } from "react-native";
import { Colors, FontSize, Radius, Shadow, Spacing, Tracking, Type } from "@/lib/theme";

const CARD_MAX_W = 360;

/** The one look every dialog drawn inside an AppModal shares: its dimmed backdrop, its card, its title. */
export const modalSurface = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: Colors.overlay,
    justifyContent: "center",
    alignItems: "center",
    padding: Spacing.lg,
  },
  card: {
    width: "100%",
    maxWidth: CARD_MAX_W,
    backgroundColor: Colors.bgCard,
    borderRadius: Radius.lg,
    borderWidth: 1,
    borderColor: Colors.borderStrong,
    padding: Spacing.lg,
    gap: Spacing.cosy,
    ...Shadow.overlay,
  },
  title: { ...Type.heading, fontSize: FontSize.xl, letterSpacing: Tracking.title },
});
