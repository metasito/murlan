import { Pressable, StyleSheet, Text, View } from "react-native";
import { AppModal } from "@/components/AppModal";
import { modalSurface } from "@/components/modalSurface";
import { a11yHidden } from "@/lib/a11y";
import { Colors, FontSize, Opacity, Radius, Spacing, TOUCH_TARGET_MIN, Type } from "@/lib/theme";

export interface ConfirmRequest {
  title: string;
  body: string;
  confirmLabel: string;
  /** Omitted for a notice the player can only acknowledge. */
  cancelLabel?: string;
  destructive?: boolean;
  onConfirm: () => void;
}

/**
 * The question `Alert.alert` cannot ask on the web.
 *
 * react-native-web's `Alert` is `static alert() {}` — an empty function — so
 * every confirmation built on it showed nothing at all on the bundle Replit
 * serves, and its destructive branch simply never ran. React Native's Modal
 * is also what buys the focus trap and Escape (tests/ui-rules/blockingOverlays.test.ts).
 */
export function ConfirmDialog({
  request,
  onClose,
}: {
  request: ConfirmRequest | null;
  onClose: () => void;
}) {
  const dismissable = request?.cancelLabel !== undefined;

  return (
    // A notice the player can only acknowledge answers Escape and ignores it:
    // there is no cancel to fall back to.
    <AppModal
      visible={request !== null}
      onRequestClose={dismissable ? onClose : () => {}}
    >
      {request && (
        <View style={styles.backdrop}>
          {dismissable && (
            <Pressable style={StyleSheet.absoluteFill} onPress={onClose} {...a11yHidden()} />
          )}
          <View style={styles.card} accessibilityViewIsModal accessibilityRole="none">
            <Text style={styles.title} accessibilityRole="header">
              {request.title}
            </Text>
            <Text style={styles.body}>{request.body}</Text>
            <View style={styles.actions}>
              {request.cancelLabel !== undefined && (
                <Pressable
                  testID="confirm-cancel"
                  onPress={onClose}
                  accessibilityRole="button"
                  accessibilityLabel={request.cancelLabel}
                  style={({ pressed }) => [styles.action, pressed && styles.pressed]}
                >
                  <Text style={styles.cancelLabel} {...a11yHidden()}>
                    {request.cancelLabel}
                  </Text>
                </Pressable>
              )}
              <Pressable
                testID="confirm-accept"
                onPress={() => {
                  onClose();
                  request.onConfirm();
                }}
                accessibilityRole="button"
                accessibilityLabel={request.confirmLabel}
                style={({ pressed }) => [
                  styles.action,
                  styles.accept,
                  request.destructive && styles.acceptDestructive,
                  pressed && styles.pressed,
                ]}
              >
                <Text
                  style={[
                    styles.acceptLabel,
                    request.destructive && styles.acceptLabelDestructive,
                  ]}
                  {...a11yHidden()}
                >
                  {request.confirmLabel}
                </Text>
              </Pressable>
            </View>
          </View>
        </View>
      )}
    </AppModal>
  );
}

const BODY_LINE_H = FontSize.sm * 1.5;

const styles = StyleSheet.create({
  backdrop: modalSurface.backdrop,
  card: modalSurface.card,
  title: modalSurface.title,
  body: { ...Type.body, lineHeight: BODY_LINE_H },
  actions: {
    flexDirection: "row",
    gap: Spacing.sm,
    marginTop: Spacing.sm,
  },
  action: {
    flex: 1,
    minWidth: TOUCH_TARGET_MIN,
    minHeight: TOUCH_TARGET_MIN,
    paddingHorizontal: Spacing.md,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: Radius.full,
    borderWidth: 1,
    borderColor: Colors.borderStrong,
  },
  accept: { backgroundColor: Colors.gold, borderColor: Colors.gold },
  acceptDestructive: { backgroundColor: Colors.danger, borderColor: Colors.danger },
  pressed: { opacity: Opacity.pressed },
  cancelLabel: { fontFamily: "Rajdhani_600SemiBold", fontSize: FontSize.md, color: Colors.text },
  acceptLabel: { fontFamily: "Rajdhani_700Bold", fontSize: FontSize.md, color: Colors.bg },
  acceptLabelDestructive: { color: Colors.white },
});
