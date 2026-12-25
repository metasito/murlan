import React, { useState } from "react";
import { KeyboardAvoidingView, StyleSheet, Text, TextInput, View } from "react-native";
import { AppModal } from "@/components/AppModal";
import { DialogCard, dialogBackdrop } from "@/components/DialogCard";
import { FieldError } from "@/components/FormField";
import { MenuButton } from "@/components/MenuButton";
import { useAuth } from "@/context/AuthContext";
import { useNotification } from "@/context/NotificationContext";
import { a11yInvalid } from "@/lib/a11y";
import { keyboardBehavior } from "@/lib/device/keyboard";
import { serverErrorMessage } from "@/lib/apiError";
import { getLocale, useTranslation } from "@/lib/i18n";
import { api } from "@/lib/query-client";
import { Colors, Font, FontSize, Radius, Spacing, Surface, Type } from "@/lib/theme";
import { useFormErrors } from "@/lib/useFormErrors";
import { useGuardedSubmit } from "@/lib/useGuardedSubmit";
import { PASSWORD_MIN } from "@/shared/passwordLength";

const MODAL_INPUT_H = 52;

/** One dialog about the player's account: up while `open`. */
interface Asked {
  open: boolean;
  onClose: () => void;
}

/**
 * A logged-in user who still knows their current password sets a new one.
 * Requires the current password (a live session alone is not proof of intent
 * to change a credential — server/http/routes/auth.ts's change-password route) and
 * clears every other session for the account on success.
 */
export function ChangePasswordDialog({ open, onClose }: Asked) {
  const { t } = useTranslation();
  const { changePassword } = useAuth();
  const { showNotification } = useNotification();
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const errors = useFormErrors(["currentPassword", "newPassword"]);

  const { busy: saving, submit, field: submitField } = useGuardedSubmit(async () => {
    errors.dismiss();
    try {
      await changePassword(currentPassword, newPassword);
      onClose();
      setCurrentPassword("");
      setNewPassword("");
      showNotification({
        type: "done",
        title: t("profile.passwordChangedTitle"),
        message: t("profile.passwordChangedBody"),
      });
    } catch (e: unknown) {
      errors.refuse(e, t("profile.changePasswordFailed"));
    }
  });

  function close() {
    if (saving) return;
    onClose();
    setCurrentPassword("");
    setNewPassword("");
    errors.dismiss();
  }

  return (
      <AppModal visible={open} onRequestClose={close} onBackdropPress={close} accessibilityLabel={t("profile.changePasswordModalTitle")}>
        <KeyboardAvoidingView behavior={keyboardBehavior({ contentAdjustsInsets: false })} style={styles.modalBackdrop} pointerEvents="box-none">
          <DialogCard title={t("profile.changePasswordModalTitle")}>
            <TextInput
              style={styles.modalInput}
              value={currentPassword}
              onChangeText={(v) => { setCurrentPassword(v); errors.dismiss(); }}
              placeholder={t("profile.changePasswordCurrentPlaceholder")}
              placeholderTextColor={Colors.textMuted}
              secureTextEntry
              autoCapitalize="none"
              autoCorrect={false}
              autoComplete="current-password"
              textContentType="password"
              accessibilityLabel={t("profile.changePasswordCurrentA11yLabel")}
              editable={!saving}
              {...a11yInvalid(!!errors.fields.currentPassword)}
              testID="input-current-password"
            />
            {errors.fields.currentPassword && (
              <FieldError text={errors.fields.currentPassword} testID="current-password-error" />
            )}
            <TextInput
              style={styles.modalInput}
              value={newPassword}
              onChangeText={(v) => { setNewPassword(v); errors.dismiss(); }}
              placeholder={t("profile.changePasswordNewPlaceholder")}
              placeholderTextColor={Colors.textMuted}
              secureTextEntry
              autoCapitalize="none"
              autoCorrect={false}
              autoComplete="new-password"
              textContentType="newPassword"
              returnKeyType="done"
              accessibilityLabel={t("profile.changePasswordNewA11yLabel")}
              {...submitField}
              {...a11yInvalid(!!errors.fields.newPassword)}
              testID="input-new-password"
            />
            {errors.fields.newPassword ? (
              <FieldError text={errors.fields.newPassword} testID="change-password-field-error" />
            ) : (
              <Text style={styles.modalHint}>{t("auth.passwordRule", { min: PASSWORD_MIN })}</Text>
            )}

            {errors.form && (
              <Text style={styles.modalError} accessibilityLiveRegion="polite" testID="change-password-error">
                {errors.form}
              </Text>
            )}

            <View style={styles.modalActions}>
              <View style={styles.modalAction}>
                <MenuButton label={t("common.cancel")} variant="ghost" onPress={close} disabled={saving} />
              </View>
              <View style={styles.modalAction}>
                <MenuButton
                  label={saving ? t("profile.changePasswordSaving") : t("common.save")}
                  onPress={submit}
                  disabled={saving || !currentPassword || !newPassword}
                />
              </View>
            </View>
          </DialogCard>
        </KeyboardAvoidingView>
      </AppModal>
  );
}

/**
 * The non-blocking nudge for an account that predates the email requirement
 * (#863, `lib/emailNudge.ts`) — never a login wall, never an `Alert`. Submitting
 * mints an `email_verify` token and sends it through the same machinery signup
 * uses; server/http/routes/auth.ts's `POST auth/verify-email` (reached from the emailed
 * link, not from this screen) is what redeems it.
 */
export function AddEmailDialog({ open, onClose, onAdded }: Asked & { onAdded: () => void }) {
  const { t } = useTranslation();
  const { addEmail } = useAuth();
  const [email, setEmail] = useState("");
  const [error, setError] = useState<string | null>(null);

  const { busy: saving, submit, field: submitField } = useGuardedSubmit(async () => {
    setError(null);
    try {
      await addEmail(email.trim());
      onClose();
      setEmail("");
      // Nothing about a new address is verified yet: straight to the screen that redeems its code.
      onAdded();
    } catch (e: unknown) {
      setError(serverErrorMessage(e, t("profile.addEmailFailed")));
    }
  });

  function close() {
    if (saving) return;
    onClose();
    setEmail("");
    setError(null);
  }

  return (
      <AppModal visible={open} onRequestClose={close} onBackdropPress={close} accessibilityLabel={t("profile.addEmailModalTitle")}>
        <KeyboardAvoidingView behavior={keyboardBehavior({ contentAdjustsInsets: false })} style={styles.modalBackdrop} pointerEvents="box-none">
          <DialogCard title={t("profile.addEmailModalTitle")}>
            <Text style={styles.body}>{t("profile.addEmailBody")}</Text>
            <TextInput
              style={styles.modalInput}
              value={email}
              onChangeText={(v) => { setEmail(v); setError(null); }}
              placeholder={t("profile.addEmailPlaceholder")}
              placeholderTextColor={Colors.textMuted}
              keyboardType="email-address"
              autoCapitalize="none"
              autoCorrect={false}
              autoComplete="email"
              textContentType="emailAddress"
              returnKeyType="done"
              accessibilityLabel={t("profile.addEmailA11yLabel")}
              {...submitField}
              testID="input-add-email"
            />

            {error && (
              <Text style={styles.modalError} accessibilityLiveRegion="polite" testID="add-email-error">
                {error}
              </Text>
            )}

            <View style={styles.modalActions}>
              <View style={styles.modalAction}>
                <MenuButton label={t("common.cancel")} variant="ghost" onPress={close} disabled={saving} />
              </View>
              <View style={styles.modalAction}>
                <MenuButton
                  label={saving ? t("profile.addEmailSaving") : t("common.save")}
                  onPress={submit}
                  disabled={saving || !email.trim()}
                />
              </View>
            </View>
          </DialogCard>
        </KeyboardAvoidingView>
      </AppModal>
  );
}

/** The state a player returns to the app in, having read the verification mail on another device: an address is on the row, but nothing has redeemed its token yet. */
export function VerifyEmailDialog({ open, onClose, email, onCode }: Asked & { email: string; /** To where the code is typed in. */ onCode: () => void }) {
  const { t } = useTranslation();
  const [resending, setResending] = useState(false);
  const [resent, setResent] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function resend() {
    setResending(true);
    setError(null);
    try {
      await api("POST auth/resend-verification", { body: { locale: getLocale() } });
      setResent(true);
    } catch (e: unknown) {
      setResent(false);
      setError(serverErrorMessage(e, t("profile.verifyEmailResendFailed")));
    }
    setResending(false);
  }

  return (
    <AppModal visible={open} onRequestClose={onClose} onBackdropPress={onClose} accessibilityLabel={t("profile.verifyEmailTitle")}>
      <View style={styles.modalBackdrop} pointerEvents="box-none">
        <DialogCard title={t("profile.verifyEmailTitle")} close={{ label: t("common.close"), onPress: onClose }}>
          <Text style={styles.body}>{t("profile.verifyEmailBody", { email })}</Text>
          {error && (
            <Text style={styles.modalError} accessibilityLiveRegion="polite" testID="verify-email-resend-error">
              {error}
            </Text>
          )}
          {resent && !error && (
            <Text style={styles.sent} accessibilityLiveRegion="polite">
              {t("profile.verifyEmailResendSuccess")}
            </Text>
          )}
          <View style={styles.modalActions}>
            <View style={styles.modalAction}>
              <MenuButton label={resending ? t("profile.verifyEmailResendSaving") : t("profile.verifyEmailResend")} variant="ghost" onPress={resend} disabled={resending} />
            </View>
            <View style={styles.modalAction}>
              <MenuButton label={t("profile.verifyEmailEnterCode")} onPress={onCode} />
            </View>
          </View>
        </DialogCard>
      </View>
    </AppModal>
  );
}

const styles = StyleSheet.create({
  body: { ...Type.body, color: Colors.text, lineHeight: FontSize.sm * 1.4 },
  sent: { ...Type.body, color: Colors.success },
  modalBackdrop: dialogBackdrop,
  modalInput: {
    minHeight: MODAL_INPUT_H,
    paddingHorizontal: Spacing.wide,
    borderRadius: Radius.md,
    ...Surface.sunk,
    fontFamily: Font.text,
    fontSize: FontSize.md,
    color: Colors.text,
  },
  modalHint: { ...Type.caption, color: Colors.textMuted },
  modalError: { ...Type.caption, color: Colors.dangerDim },
  modalActions: { flexDirection: "row", alignItems: "center", gap: Spacing.sm, marginTop: Spacing.sm },
  modalAction: { flex: 1 },
});
