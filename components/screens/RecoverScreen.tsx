import React, { useRef, useState } from "react";
import { TextInput, type TextInputInstance } from "react-native";
import { router } from "expo-router";
import { AccountKeys, AccountPage, lowPage, PasswordField } from "@/components/AccountPage";
import { usePage } from "@/components/pageFrame";
import { MenuButton } from "@/components/MenuButton";
import { FormField, FormRow, FormLink, FormNotice, fieldStyles } from "@/components/FormField";
import { getLocale, useTranslation } from "@/lib/i18n";
import { api } from "@/lib/query-client";
import { a11yInvalid } from "@/lib/a11y";
import { useFormErrors } from "@/lib/useFormErrors";
import { PASSWORD_MIN } from "@/shared/passwordLength";
import { Colors } from "@/lib/theme";
import { useGuardedSubmit, useReturnFocuses } from "@/lib/useGuardedSubmit";

type Step = "request" | "reset";

/**
 * Two steps, one screen, because they are one errand: request a reset by
 * email, then redeem the code and choose a new password. A player who
 * already holds a code — closed the app, read the mail, came back — skips
 * step 1 rather than requesting a second one.
 */
export function RecoverScreen() {
  const { t } = useTranslation();
  const [step, setStep] = useState<Step>("request");
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const errors = useFormErrors(["email", "token", "newPassword"]);
  const [unseen, setUnseen] = useState(false);
  /** The password has been typed in, so its rule stands over the fields. */
  const [ruled, setRuled] = useState(false);
  const passwordRef = useRef<TextInputInstance>(null);
  const codeReturn = useReturnFocuses(passwordRef);

  const request = useGuardedSubmit(async () => {
    if (!email.trim()) {
      errors.at(["email"], t("recover.missingEmail"));
      return;
    }
    errors.dismiss();
    try {
      await api("POST auth/request-password-reset", { body: { email: email.trim(), locale: getLocale() } });
      setStep("reset");
    } catch (e: unknown) {
      errors.refuse(e, t("recover.requestFailed"), ["email"]);
    }
  });

  const reset = useGuardedSubmit(async () => {
    const missing = [...(code.trim() ? [] : (["token"] as const)), ...(newPassword.trim() ? [] : (["newPassword"] as const))];
    if (missing.length > 0) {
      errors.at(missing, t("recover.missingFields"));
      return;
    }
    errors.dismiss();
    try {
      await api("POST auth/reset-password", { body: { token: code.trim(), newPassword } });
      // reset-password mints no session: the password just chosen is the
      // thing to prove, not this request.
      router.replace({ pathname: "/auth", params: { notice: "passwordReset" } });
    } catch (e: unknown) {
      errors.refuse(e, t("recover.resetFailed"), ["token"]);
    }
  });

  const requesting = step === "request";
  const low = lowPage(usePage());
  const rule = t("auth.passwordRule", { min: PASSWORD_MIN });
  return (
    <AccountPage title={t("recover.title")} mood={unseen ? "shut" : undefined} words={requesting ? t("recover.requestIntro") : ruled && !errors.bad("newPassword") ? rule : t("recover.noticeBody")}>
      {requesting ? (
        <>
          <FormField label={t("recover.emailLabel")} icon="mail-outline" error={errors.fields.email}>
            <TextInput
              style={fieldStyles.labelled}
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
              {...a11yInvalid(errors.bad("email"))}
              accessibilityLabel={t("recover.emailLabel")}
              testID="input-recover-email"
            />
          </FormField>
          {errors.form && <FormNotice tone="error" text={errors.form} />}
          <AccountKeys>
            <MenuButton
              label={request.busy ? t("recover.requestSaving") : t("recover.requestSubmit")}
              onPress={request.submit}
              variant="primary"
              loading={request.busy}
              accessibilityLabel={t("recover.requestSubmit")}
            />
            <FormLink label={t("recover.haveCodeAlready")} onPress={() => { errors.dismiss(); setStep("reset"); }} />
          </AccountKeys>
        </>
      ) : (
        <>
          <FormRow across={low}>
            <FormField label={t("recover.codeLabel")} icon="key-outline" error={errors.fields.token}>
              <TextInput
                style={fieldStyles.labelled}
                value={code}
                onChangeText={(v) => { setCode(v); errors.dismiss(); }}
                placeholder={t("recover.codePlaceholder")}
                placeholderTextColor={Colors.textMuted}
                autoCapitalize="none"
                autoCorrect={false}
                {...codeReturn}
                {...a11yInvalid(errors.bad("token"))}
                accessibilityLabel={t("recover.codeA11yLabel")}
                testID="input-recover-code"
              />
            </FormField>
            <PasswordField
              ref={passwordRef}
              label={t("recover.newPasswordLabel")}
              hint={rule}
              error={errors.fields.newPassword}
              invalid={errors.bad("newPassword")}
              value={newPassword}
              onChangeText={(v) => { setNewPassword(v); errors.dismiss(); }}
              autoComplete="new-password"
              textContentType="newPassword"
              {...reset.field}
              onFocus={() => setRuled(true)}
              onSeen={setUnseen}
              testID="input-recover-new-password"
            />
          </FormRow>
          {errors.form && <FormNotice tone="error" text={errors.form} />}
          <AccountKeys>
            <MenuButton
              label={reset.busy ? t("recover.resetSaving") : t("recover.resetSubmit")}
              onPress={reset.submit}
              variant="primary"
              loading={reset.busy}
              accessibilityLabel={t("recover.resetSubmit")}
            />
            <FormLink label={t("recover.backToEmail")} onPress={() => { errors.dismiss(); setCode(""); setStep("request"); }} />
          </AccountKeys>
        </>
      )}
    </AccountPage>
  );
}
