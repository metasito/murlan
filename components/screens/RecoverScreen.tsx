import React, { useRef, useState } from "react";
import { type TextInputInstance } from "react-native";
import { router, useLocalSearchParams } from "expo-router";
import { AccountPage, PasswordField } from "@/components/AccountPage";
import type { Said } from "@/components/CardTold";
import { EmailInput, FieldInput, FormField, FormLink } from "@/components/FormField";
import { useAppleAvailable } from "@/lib/device/appleSignIn";
import { getLocale, useTranslation } from "@/lib/i18n";
import { api } from "@/lib/query-client";
import { a11yInvalid } from "@/lib/a11y";
import { useFormErrors } from "@/lib/useFormErrors";
import { PASSWORD_MIN } from "@/shared/passwordLength";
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
  const { next } = useLocalSearchParams<{ next?: string }>();
  const [step, setStep] = useState<Step>("request");
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const errors = useFormErrors(["email", "code", "newPassword"]);
  const under = (field: "email" | "code" | "newPassword") => ({ error: errors.fields[field], refused: errors.fields[field] });
  const [unseen, setUnseen] = useState(false);
  const emailRef = useRef<TextInputInstance>(null);
  const codeRef = useRef<TextInputInstance>(null);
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
    const missing = [...(code.trim() ? [] : (["code"] as const)), ...(newPassword.trim() ? [] : (["newPassword"] as const))];
    if (missing.length > 0) {
      errors.at(missing, t("recover.missingFields"));
      return;
    }
    errors.dismiss();
    try {
      await api("POST auth/reset-password", { body: { email: email.trim(), code: code.trim(), newPassword } });
      // reset-password mints no session: the password just chosen is the
      // thing to prove, not this request.
      router.dismissTo({ pathname: "/auth", params: { notice: "passwordReset", next } });
    } catch (e: unknown) {
      errors.refuse(e, t("recover.resetFailed"), ["code"]);
    }
  });

  // The code is redeemed against its address, so skipping the request still needs one.
  const haveCode = () => {
    if (!email.trim()) {
      errors.at(["email"], t("recover.missingEmail"));
      return;
    }
    errors.dismiss();
    setStep("reset");
  };

  /** Laid as the form it is come to from is. */
  const clear = useAppleAvailable();
  const passwordRule = { text: t("auth.passwordRuleShort", { min: PASSWORD_MIN }), kept: newPassword.length >= PASSWORD_MIN };
  const requesting = step === "request";
  const said: Said = errors.form ? { text: errors.form, of: "failed" } : { text: t(requesting ? "recover.requestIntro" : "recover.noticeBody") };
  const emailField = (
    <FormField label={t("recover.emailLabel")} icon="mail-outline" {...under("email")}>
      <EmailInput
        ref={emailRef}
        value={email}
        onChangeText={(v) => { setEmail(v); errors.dismiss(); }}
        placeholder={t("recover.emailPlaceholder")}
        autoComplete="email"
        textContentType="emailAddress"
        returnKeyType="done"
        {...request.field}
        {...a11yInvalid(errors.bad("email"))}
        accessibilityLabel={t("recover.emailLabel")}
        testID="input-recover-email"
      />
    </FormField>
  );
  const codeField = (
    <FormField label={t("recover.codeLabel")} icon="key-outline" {...under("code")}>
      <FieldInput
        ref={codeRef}
        value={code}
        onChangeText={(v) => { setCode(v); errors.dismiss(); }}
        placeholder={t("recover.codePlaceholder")}
        autoCapitalize="characters"
        autoCorrect={false}
        spellCheck={false}
        autoComplete="one-time-code"
        textContentType="oneTimeCode"
        {...codeReturn}
        {...a11yInvalid(errors.bad("code"))}
        accessibilityLabel={t("recover.codeA11yLabel")}
        testID="input-recover-code"
      />
    </FormField>
  );
  const passwordField = (
    <PasswordField
      ref={passwordRef}
      label={t("recover.newPasswordLabel")}
      hint={t("auth.passwordRule", { min: PASSWORD_MIN })}
      rule={passwordRule}
      {...under("newPassword")}
      invalid={errors.bad("newPassword")}
      value={newPassword}
      onChangeText={(v) => { setNewPassword(v); errors.dismiss(); }}
      autoComplete="new-password"
      textContentType="newPassword"
      {...reset.field}
      onSeen={setUnseen}
      testID="input-recover-new-password"
    />
  );
  return (
    <AccountPage
      title={t("recover.title")}
      mood={unseen ? "shut" : errors.any ? "sour" : undefined}
      said={said}
      form={
        requesting
          ? {
              clear,
              rows: 2,
              fields: [{ name: "email", ref: emailRef, node: emailField, error: errors.fields.email }],
              refused: errors.first,
              submit: { label: request.busy ? t("recover.requestSaving") : t("recover.requestSubmit"), a11yLabel: t("recover.requestSubmit"), onPress: request.submit, loading: request.busy },
              link: <FormLink label={t("recover.haveCodeAlready")} onPress={haveCode} />,
            }
          : {
              clear,
              fields: [
                { name: "code", ref: codeRef, node: codeField, error: errors.fields.code },
                { name: "newPassword", ref: passwordRef, node: passwordField, error: errors.fields.newPassword, rule: passwordRule },
              ],
              refused: errors.first,
              submit: { label: reset.busy ? t("recover.resetSaving") : t("common.save"), a11yLabel: t("common.save"), onPress: reset.submit, loading: reset.busy },
              link: <FormLink label={t("recover.backToEmail")} onPress={() => { errors.dismiss(); setCode(""); setStep("request"); }} />,
            }
      }
    />
  );
}
