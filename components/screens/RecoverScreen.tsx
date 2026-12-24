import React, { useState } from "react";
import { View, Text, TextInput, StyleSheet } from "react-native";
import { router } from "expo-router";
import { ScreenHeader } from "@/components/ScreenHeader";
import { MenuLayout } from "@/components/MenuLayout";
import { useAside } from "@/components/pageFrame";
import { FRAME_TALL } from "@/components/parts/Frame";
import { JESTER } from "@/components/parts/figureModel";
import { Portrait } from "@/components/parts/Portrait";
import { MenuButton } from "@/components/MenuButton";
import { FormField, FormRow, FormLink, FormNotice, fieldStyles } from "@/components/FormField";
import { getLocale, useTranslation } from "@/lib/i18n";
import { api } from "@/lib/query-client";
import { a11yInvalid } from "@/lib/a11y";
import { useFormErrors } from "@/lib/useFormErrors";
import { PASSWORD_MIN } from "@/shared/passwordLength";
import { Colors, Spacing } from "@/lib/theme";
import { useGuardedSubmit } from "@/lib/useGuardedSubmit";

type Step = "request" | "reset";

/**
 * Two steps, one screen, because they are one errand: request a reset by
 * email, then redeem the code and choose a new password. A player who
 * already holds a code — closed the app, read the mail, came back — skips
 * step 1 rather than requesting a second one.
 */
export function RecoverScreen() {
  const { t } = useTranslation();
  const { lying, h: asideH } = useAside();
  const [step, setStep] = useState<Step>("request");
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const errors = useFormErrors(["email", "newPassword"]);

  const request = useGuardedSubmit(async () => {
    if (!email.trim()) {
      errors.say(t("recover.missingEmail"));
      return;
    }
    errors.dismiss();
    try {
      await api("POST auth/request-password-reset", { body: { email: email.trim(), locale: getLocale() } });
      setStep("reset");
    } catch (e: unknown) {
      errors.refuse(e, t("recover.requestFailed"));
    }
  });

  const reset = useGuardedSubmit(async () => {
    if (!code.trim() || !newPassword.trim()) {
      errors.say(t("recover.missingFields"));
      return;
    }
    errors.dismiss();
    try {
      await api("POST auth/reset-password", { body: { token: code.trim(), newPassword } });
      // reset-password mints no session: the password just chosen is the
      // thing to prove, not this request.
      router.replace({ pathname: "/auth", params: { notice: "passwordReset" } });
    } catch (e: unknown) {
      errors.refuse(e, t("recover.resetFailed"));
    }
  });

  return (
    <MenuLayout header={<ScreenHeader title={t("recover.title")} />} aside={lying ? <View style={styles.face}><Portrait name={JESTER} w={Math.min(FACE_W, asideH / FRAME_TALL)} /></View> : undefined}>
          {step === "request" ? (
            <View style={styles.form}>
              <Text style={fieldStyles.body}>{t("recover.requestIntro")}</Text>

              <FormField label={t("recover.emailLabel")} icon="mail-outline" error={errors.fields.email}>
                <TextInput
                  style={fieldStyles.input}
                  value={email}
                  onChangeText={(v) => { setEmail(v); errors.dismiss(); }}
                  placeholder={t("recover.emailPlaceholder")}
                  placeholderTextColor={Colors.textMuted}
                  autoCapitalize="none"
                  autoCorrect={false}
                  keyboardType="email-address"
                  autoComplete="email"
                  textContentType="emailAddress"
                  returnKeyType="done"
                  {...request.field}
                  {...a11yInvalid(!!errors.fields.email)}
                  accessibilityLabel={t("recover.emailLabel")}
                  testID="input-recover-email"
                />
              </FormField>

              {errors.form && <FormNotice tone="error" text={errors.form} />}

              <MenuButton
                label={request.busy ? t("recover.requestSaving") : t("recover.requestSubmit")}
                onPress={request.submit}
                variant="primary"
                loading={request.busy}
                accessibilityLabel={t("recover.requestSubmit")}
              />
              <FormLink
                label={t("recover.haveCodeAlready")}
                onPress={() => { errors.dismiss(); setStep("reset"); }}
              />
            </View>
          ) : (
            <View style={styles.form}>
              <Text style={fieldStyles.body}>{t("recover.noticeBody")}</Text>

              <FormRow>
                <FormField label={t("recover.codeLabel")} icon="key-outline">
                  <TextInput
                    style={fieldStyles.input}
                    value={code}
                    onChangeText={(v) => { setCode(v); errors.dismiss(); }}
                    placeholder={t("recover.codePlaceholder")}
                    placeholderTextColor={Colors.textMuted}
                    autoCapitalize="none"
                    autoCorrect={false}
                    returnKeyType="next"
                    accessibilityLabel={t("recover.codeA11yLabel")}
                    testID="input-recover-code"
                  />
                </FormField>

                <FormField
                  label={t("recover.newPasswordLabel")}
                  icon="lock-closed-outline"
                  hint={t("auth.passwordRule", { min: PASSWORD_MIN })}
                  error={errors.fields.newPassword}
                >
                  <TextInput
                    style={fieldStyles.input}
                    value={newPassword}
                    onChangeText={(v) => { setNewPassword(v); errors.dismiss(); }}
                    placeholder={t("recover.newPasswordPlaceholder")}
                    placeholderTextColor={Colors.textMuted}
                    secureTextEntry
                    autoCapitalize="none"
                    autoComplete="new-password"
                    textContentType="newPassword"
                    returnKeyType="done"
                    {...reset.field}
                    {...a11yInvalid(!!errors.fields.newPassword)}
                    accessibilityLabel={t("recover.newPasswordLabel")}
                    testID="input-recover-new-password"
                  />
                </FormField>
              </FormRow>

              {errors.form && <FormNotice tone="error" text={errors.form} />}

              <MenuButton
                label={reset.busy ? t("recover.resetSaving") : t("recover.resetSubmit")}
                onPress={reset.submit}
                variant="primary"
                loading={reset.busy}
                accessibilityLabel={t("recover.resetSubmit")}
              />
              <FormLink
                label={t("recover.backToEmail")}
                onPress={() => { errors.dismiss(); setCode(""); setStep("request"); }}
              />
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
