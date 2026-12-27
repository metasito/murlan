import React, { useState } from "react";
import { KeyboardAvoidingView, ScrollView, StyleSheet, Text, View } from "react-native";
import { AppModal } from "@/components/AppModal";
import { DialogCard, dialogBackdrop } from "@/components/DialogCard";
import { PasswordField } from "@/components/AccountPage";
import { EmailInput, FieldError, FormField } from "@/components/FormField";
import { MenuButton } from "@/components/MenuButton";
import { useAuth } from "@/context/AuthContext";
import { useNotification } from "@/context/NotificationContext";
import { a11yInvalid } from "@/lib/a11y";
import { keyboardBehavior } from "@/lib/device/keyboard";
import { serverErrorMessage } from "@/lib/apiError";
import { getLocale, useTranslation } from "@/lib/i18n";
import { api } from "@/lib/query-client";
import { Colors, FontSize, Spacing, Type } from "@/lib/theme";
import { useFormErrors } from "@/lib/useFormErrors";
import { useGuardedSubmit } from "@/lib/useGuardedSubmit";
import { PASSWORD_MIN } from "@/shared/passwordLength";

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
  const rule = t("auth.passwordRule", { min: PASSWORD_MIN });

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
            <ScrollView style={styles.fields} contentContainerStyle={styles.fieldsContent} keyboardShouldPersistTaps="handled">
            <PasswordField
              label={t("profile.changePasswordCurrentA11yLabel")}
              error={errors.fields.currentPassword}
              errorTestID="current-password-error"
              invalid={errors.bad("currentPassword")}
              value={currentPassword}
              onChangeText={(v) => { setCurrentPassword(v); errors.dismiss(); }}
              autoCorrect={false}
              autoComplete="current-password"
              textContentType="password"
              editable={!saving}
              testID="input-current-password"
            />
            <PasswordField
              label={t("profile.changePasswordNewA11yLabel")}
              hint={rule}
              error={errors.fields.newPassword}
              errorTestID="change-password-field-error"
              invalid={errors.bad("newPassword")}
              value={newPassword}
              onChangeText={(v) => { setNewPassword(v); errors.dismiss(); }}
              autoCorrect={false}
              autoComplete="new-password"
              textContentType="newPassword"
              {...submitField}
              testID="input-new-password"
            />
            {!errors.fields.newPassword && <Text style={styles.modalHint}>{rule}</Text>}

            {errors.form && <FieldError text={errors.form} testID="change-password-error" />}
            </ScrollView>

            <View style={styles.modalActions}>
              <View style={styles.modalAction}>
                <MenuButton style={styles.fill} label={t("common.cancel")} variant="ghost" onPress={close} disabled={saving} />
              </View>
              <View style={styles.modalAction}>
                <MenuButton style={styles.fill}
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
 * The non-blocking nudge for an account holding no address
 * (#863, `lib/emailNudge.ts`) — never a login wall, never an `Alert`. Submitting
 * mints an `email_verify` token and sends it through the same machinery signup
 * uses; server/http/routes/auth.ts's `POST auth/verify-email` (reached from the emailed
 * link, not from this screen) is what redeems it.
 */
export function AddEmailDialog({ open, onClose, onAdded }: Asked & { onAdded: () => void }) {
  const { t } = useTranslation();
  const { addEmail } = useAuth();
  const [email, setEmail] = useState("");
  const errors = useFormErrors(["email"]);

  const { busy: saving, submit, field: submitField } = useGuardedSubmit(async () => {
    errors.dismiss();
    try {
      await addEmail(email.trim());
      onClose();
      setEmail("");
      // Nothing about a new address is verified yet: straight to the screen that redeems its code.
      onAdded();
    } catch (e: unknown) {
      errors.refuse(e, t("profile.addEmailFailed"), ["email"]);
    }
  });

  function close() {
    if (saving) return;
    onClose();
    setEmail("");
    errors.dismiss();
  }

  return (
      <AppModal visible={open} onRequestClose={close} onBackdropPress={close} accessibilityLabel={t("profile.addEmailModalTitle")}>
        <KeyboardAvoidingView behavior={keyboardBehavior({ contentAdjustsInsets: false })} style={styles.modalBackdrop} pointerEvents="box-none">
          <DialogCard title={t("profile.addEmailModalTitle")}>
            <ScrollView style={styles.fields} contentContainerStyle={styles.fieldsContent} keyboardShouldPersistTaps="handled">
            <Text style={styles.body}>{t("profile.addEmailBody")}</Text>
            <FormField label={t("auth.emailLabel")} icon="mail-outline" error={errors.fields.email} errorTestID="add-email-error">
              <EmailInput
                value={email}
                onChangeText={(v) => { setEmail(v); errors.dismiss(); }}
                placeholder={t("profile.addEmailPlaceholder")}
                placeholderTextColor={Colors.textMuted}
                autoComplete="email"
                textContentType="emailAddress"
                returnKeyType="done"
                accessibilityLabel={t("profile.addEmailA11yLabel")}
                {...submitField}
                {...a11yInvalid(errors.bad("email"))}
                testID="input-add-email"
              />
            </FormField>
            {errors.form && <FieldError text={errors.form} testID="add-email-failed" />}
            </ScrollView>

            <View style={styles.modalActions}>
              <View style={styles.modalAction}>
                <MenuButton style={styles.fill} label={t("common.cancel")} variant="ghost" onPress={close} disabled={saving} />
              </View>
              <View style={styles.modalAction}>
                <MenuButton style={styles.fill}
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
          {error && <FieldError text={error} testID="verify-email-resend-error" />}
          {resent && !error && (
            <Text style={styles.sent} accessibilityLiveRegion="polite">
              {t("profile.verifyEmailResendSuccess")}
            </Text>
          )}
          <View style={styles.modalActions}>
            <View style={styles.modalAction}>
              <MenuButton style={styles.fill} label={resending ? t("profile.verifyEmailResendSaving") : t("profile.verifyEmailResend")} variant="ghost" onPress={resend} disabled={resending} />
            </View>
            <View style={styles.modalAction}>
              <MenuButton style={styles.fill} label={t("profile.verifyEmailEnterCode")} onPress={onCode} />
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
  /** The fields give up what the keyboard takes; the actions stay pinned below them. */
  fields: { flexShrink: 1, minHeight: 0 },
  fieldsContent: { gap: Spacing.cosy },
  modalHint: Type.body,
  modalActions: { flexDirection: "row", alignItems: "stretch", gap: Spacing.sm, marginTop: Spacing.sm },
  modalAction: { flex: 1 },
  fill: { flexGrow: 1 },
});
