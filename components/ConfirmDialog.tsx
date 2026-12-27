import { useEffect, useState, type ReactNode } from "react";
import { StyleSheet, Text, View } from "react-native";
import { AppModal } from "@/components/AppModal";
import { MenuButton } from "@/components/MenuButton";
import { DialogCard, dialogBackdrop, useDialogScale } from "@/components/DialogCard";
import { byTestId, restoreFocus } from "@/lib/focus";
import { FontSize, Spacing, Type } from "@/lib/theme";

export interface ConfirmRequest {
  title: string;
  body: string;
  confirmLabel: string;
  /** Omitted for a notice the player can only acknowledge. */
  cancelLabel?: string;
  /** Something is lost by it. */
  destructive?: boolean;
  /** It neither loses anything nor leads into anything: gold is for what brings the player in. */
  plain?: boolean;
  onConfirm: () => void;
  /** Whom it is about, standing in the slab beside its words. */
  face?: ReactNode;
  /** A second way out, beside cancel, with the confirm on a row of its own. It closes nothing itself, so it may ask a question of its own. */
  alternative?: { label: string; onPress: () => void };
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
  request: asked,
  onClose,
  onDismiss,
}: {
  request: ConfirmRequest | null;
  onClose: () => void;
  onDismiss?: () => void;
}) {
  // Still said while its card goes.
  const [last, setLast] = useState(asked);
  if (asked && asked !== last) setLast(asked);
  const request = asked ?? last;
  // One question taking another's place unmounts the button that held focus.
  useEffect(() => restoreFocus([byTestId("confirm-cancel"), byTestId("confirm-accept")]), [request?.title]);

  const k = useDialogScale();
  const dismissable = request?.cancelLabel !== undefined;
  const accept = request && (
    <MenuButton
      testID="confirm-accept"
      label={request.confirmLabel}
      variant={request.destructive ? "danger" : request.plain ? "ivory" : "primary"}
      size="sm"
      k={k}
      haptic="medium"
      onPress={() => {
        onClose();
        request.onConfirm();
      }}
    />
  );

  return (
    // A notice the player can only acknowledge answers Escape and ignores it:
    // there is no cancel to fall back to.
    <AppModal
      visible={asked !== null}
      accessibilityLabel={request?.title ?? ""}
      onRequestClose={dismissable ? onClose : () => {}}
      onDismiss={onDismiss}
      onBackdropPress={dismissable ? onClose : undefined}
    >
      {request && (
        <View style={styles.backdrop} pointerEvents="box-none">
          <DialogCard title={request.title} face={request.face} k={k}>
            <Text style={[styles.body, k !== 1 && { fontSize: FontSize.md * k, lineHeight: BODY_LINE_H * k }]}>{request.body}</Text>
            {request.alternative && <View style={styles.apart}>{accept}</View>}
            <View style={[styles.actions, request.alternative ? styles.wrapping : [styles.apart, styles.paired]]}>
              {request.cancelLabel !== undefined && (
                <View style={request.alternative ? styles.asWide : styles.action}>
                  <MenuButton
                    testID="confirm-cancel"
                    label={request.cancelLabel}
                    variant="ghost"
                    size="sm"
                    k={k}
                    onPress={onClose}
                  />
                </View>
              )}
              <View style={request.alternative ? styles.asWide : styles.action}>
                {request.alternative ? (
                  <MenuButton
                    testID="confirm-alternative"
                    label={request.alternative.label}
                    variant="ghost"
                    size="sm"
                    k={k}
                    onPress={request.alternative.onPress}
                  />
                ) : (
                  accept
                )}
              </View>
            </View>
          </DialogCard>
        </View>
      )}
    </AppModal>
  );
}

const BODY_LINE_H = 22;

const styles = StyleSheet.create({
  backdrop: dialogBackdrop,
  body: { ...Type.body, fontSize: FontSize.md, lineHeight: BODY_LINE_H },
  actions: {
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.sm,
  },
  apart: { marginTop: Spacing.sm },
  /** Cancel and its action stand the same height, even where a label wraps to two lines. */
  paired: { alignItems: "stretch" },
  action: { flex: 1 },
  wrapping: { flexWrap: "wrap" },
  asWide: { flexGrow: 1, maxWidth: "100%" },
});
