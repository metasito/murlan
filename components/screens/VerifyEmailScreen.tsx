import React, { useState } from "react";
import { View, Text, TextInput, StyleSheet } from "react-native";
import { useLocalSearchParams } from "expo-router";
import { ScreenHeader } from "@/components/ScreenHeader";
import { leaveScreen } from "@/lib/goHome";
import { MenuLayout } from "@/components/MenuLayout";
import { useAside } from "@/components/pageFrame";
import { FRAME_TALL } from "@/components/parts/Frame";
import { JESTER } from "@/components/parts/figureModel";
import { Portrait } from "@/components/parts/Portrait";
import { MenuButton } from "@/components/MenuButton";
import { EmptyBlock } from "@/components/StateBlock";
import { FormField, FormRow, FormLink, FormNotice, fieldStyles } from "@/components/FormField";
import { useAuth } from "@/context/AuthContext";
import { getLocale, useTranslation } from "@/lib/i18n";
import { api } from "@/lib/query-client";
import { a11yInvalid } from "@/lib/a11y";
import { useFormErrors } from "@/lib/useFormErrors";
import { Colors, Spacing } from "@/lib/theme";
import { useGuardedSubmit } from "@/lib/useGuardedSubmit";

/**
 * Reachable signed-in or signed-out: the redeem route is public — the code
 * plus the email it was sent to is the credential (server/http/authTokens.ts) —
 * and a player who read the mail on another device may land here with no
 * session on this one at all. The email field is prefilled from the signed-in
 * user or the `email` route param (set by app/auth.tsx after signup) but
 * stays editable for that signed-out case.
 */
export function VerifyEmailScreen() {
  const { t } = useTranslation();
  const { lying, h: asideH } = useAside();
  const { user, refreshUser } = useAuth();
  const params = useLocalSearchParams<{ email?: string }>();
  const [email, setEmail] = useState(params.email || user?.email || "");
  const [code, setCode] = useState("");

  // AuthContext's boot check usually resolves after first render, so the
  // initialiser above catches the address only when it was already there. This
  // is the other case, and like it, fills only an empty field.
  const signedInEmail = user?.email;
  const [filledFrom, setFilledFrom] = useState(signedInEmail);
  if (signedInEmail !== filledFrom) {
    setFilledFrom(signedInEmail);
    if (signedInEmail) setEmail((current) => current || signedInEmail);
  }
  const [verified, setVerified] = useState(false);
  const errors = useFormErrors(["email"]);
  const [notice, setNotice] = useState<string | null>(null);

  const verify = useGuardedSubmit(async () => {
    if (resending) return;
    const trimmedEmail = email.trim();
    const trimmedCode = code.trim();
    if (!trimmedEmail) {
      errors.say(t("verifyEmail.missingEmail"));
      return;
    }
    if (!trimmedCode) {
      errors.say(t("verifyEmail.missingCode"));
      return;
    }
    errors.dismiss();
    setNotice(null);
    try {
      await api("POST auth/verify-email", { body: { email: trimmedEmail, code: trimmedCode } });
      await refreshUser();
      setVerified(true);
    } catch (e: unknown) {
      errors.refuse(e, t("verifyEmail.failed"));
    }
  });

  // Resends to the signed-in account's own address (server/http/routes/auth.ts), never
  // to whatever is currently typed in the email field above, so the notice
  // names the actual destination rather than implying the field controls it.
  const { busy: resending, submit: resend } = useGuardedSubmit(async () => {
    const destination = user?.email ?? "";
    errors.dismiss();
    setNotice(null);
    try {
      await api("POST auth/resend-verification", { body: { locale: getLocale() } });
      setNotice(t("verifyEmail.resendSent", { email: destination }));
    } catch (e: unknown) {
      errors.refuse(e, t("verifyEmail.resendFailed"));
    }
  });

  return (
    <MenuLayout header={<ScreenHeader title={t("verifyEmail.title")} />} aside={lying ? <View style={styles.face}><Portrait name={user?.username ?? JESTER} w={Math.min(FACE_W, asideH / FRAME_TALL)} /></View> : undefined}>
          {verified ? (
            <View style={styles.form}>
              <EmptyBlock
                title={t("verifyEmail.successTitle")}
                body={t("verifyEmail.successBody")}
              />
              <MenuButton label={t("verifyEmail.done")} onPress={leaveScreen} variant="primary" />
            </View>
          ) : (
            <View style={styles.form}>
              <Text style={fieldStyles.body}>{t("verifyEmail.body")}</Text>

              <FormRow>
                <FormField label={t("auth.emailLabel")} icon="mail-outline" error={errors.fields.email}>
                  <TextInput
                    style={fieldStyles.input}
                    value={email}
                    onChangeText={(v) => { setEmail(v); errors.dismiss(); }}
                    placeholder={t("auth.emailPlaceholder")}
                    placeholderTextColor={Colors.textMuted}
                    autoCapitalize="none"
                    autoCorrect={false}
                    keyboardType="email-address"
                    accessibilityLabel={t("auth.emailLabel")}
                    {...a11yInvalid(!!errors.fields.email)}
                    testID="input-verify-email-address"
                  />
                </FormField>

                <FormField label={t("verifyEmail.codeLabel")} icon="key-outline">
                  <TextInput
                    style={fieldStyles.input}
                    value={code}
                    onChangeText={(v) => { setCode(v); errors.dismiss(); }}
                    placeholder={t("verifyEmail.codePlaceholder")}
                    placeholderTextColor={Colors.textMuted}
                    autoCapitalize="none"
                    autoCorrect={false}
                    keyboardType="number-pad"
                    maxLength={6}
                    returnKeyType="done"
                    {...verify.field}
                    editable={!verify.busy && !resending}
                    accessibilityLabel={t("verifyEmail.codeA11yLabel")}
                    testID="input-verify-email-code"
                  />
                </FormField>
              </FormRow>

              {errors.form && <FormNotice tone="error" text={errors.form} />}
              {notice && <FormNotice tone="success" text={notice} />}

              <MenuButton
                label={verify.busy ? t("verifyEmail.saving") : t("verifyEmail.submit")}
                onPress={verify.submit}
                variant="primary"
                loading={verify.busy}
                accessibilityLabel={t("verifyEmail.submit")}
              />

              {user?.emailVerified === false && (
                <FormLink
                  label={t("verifyEmail.resend")}
                  busyLabel={resending ? t("verifyEmail.resending") : undefined}
                  onPress={resend}
                  disabled={resending}
                />
              )}
            </View>
          )}
    </MenuLayout>
  );
}

const FACE_W = 184;

const styles = StyleSheet.create({
  face: { alignItems: "center", paddingTop: Spacing.sm },
  form: { gap: Spacing.cosy },
});
