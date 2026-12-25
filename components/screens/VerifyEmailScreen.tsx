import React, { useState } from "react";
import { TextInput, StyleSheet } from "react-native";
import { useLocalSearchParams } from "expo-router";
import { leaveScreen } from "@/lib/goHome";
import { AccountKeys, AccountPage, AccountSaid } from "@/components/AccountPage";
import { MenuButton } from "@/components/MenuButton";
import { FormField, FormLink, FormNotice, fieldStyles } from "@/components/FormField";
import { useAuth } from "@/context/AuthContext";
import { getLocale, useTranslation } from "@/lib/i18n";
import { api } from "@/lib/query-client";
import { a11yInvalid } from "@/lib/a11y";
import { useFormErrors } from "@/lib/useFormErrors";
import { Colors } from "@/lib/theme";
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
  const errors = useFormErrors(["email", "code"]);
  const [notice, setNotice] = useState<string | null>(null);

  const verify = useGuardedSubmit(async () => {
    if (resending) return;
    const trimmedEmail = email.trim();
    const trimmedCode = code.trim();
    if (!trimmedEmail) {
      errors.at(["email"], t("verifyEmail.missingEmail"));
      return;
    }
    if (!trimmedCode) {
      errors.at(["code"], t("verifyEmail.missingCode"));
      return;
    }
    errors.dismiss();
    setNotice(null);
    try {
      await api("POST auth/verify-email", { body: { email: trimmedEmail, code: trimmedCode } });
      await refreshUser();
      setVerified(true);
    } catch (e: unknown) {
      errors.refuse(e, t("verifyEmail.failed"), ["code"]);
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

  if (verified) {
    return (
      <AccountPage title={t("verifyEmail.title")} name={user?.username} mood="glad">
        <AccountSaid title={t("verifyEmail.successTitle")} body={t("verifyEmail.successBody")}>
          <MenuButton label={t("verifyEmail.done")} onPress={leaveScreen} variant="primary" />
        </AccountSaid>
      </AccountPage>
    );
  }
  return (
    <AccountPage title={t("verifyEmail.title")} name={user?.username} words={t("verifyEmail.body")}>
      <FormField label={t("auth.emailLabel")} icon="mail-outline" error={errors.fields.email}>
        <TextInput
          style={fieldStyles.labelled}
          value={email}
          onChangeText={(v) => { setEmail(v); errors.dismiss(); }}
          autoCapitalize="none"
          autoCorrect={false}
          keyboardType="email-address"
          accessibilityLabel={t("auth.emailLabel")}
          {...a11yInvalid(errors.bad("email"))}
          testID="input-verify-email-address"
        />
      </FormField>
      <FormField label={t("verifyEmail.codeLabel")} icon="key-outline" error={errors.fields.code}>
        <TextInput
          style={[fieldStyles.labelled, styles.code]}
          value={code}
          onChangeText={(v) => { setCode(v); errors.dismiss(); }}
          placeholder={t("verifyEmail.codePlaceholder")}
          placeholderTextColor={Colors.textMuted}
          autoCapitalize="none"
          autoCorrect={false}
          keyboardType="number-pad"
          autoComplete="one-time-code"
          textContentType="oneTimeCode"
          maxLength={6}
          returnKeyType="done"
          {...verify.field}
          editable={!verify.busy && !resending}
          {...a11yInvalid(errors.bad("code"))}
          accessibilityLabel={t("verifyEmail.codeA11yLabel")}
          testID="input-verify-email-code"
        />
      </FormField>
      {errors.form && <FormNotice tone="error" text={errors.form} />}
      {notice && <FormNotice tone="success" text={notice} />}
      <AccountKeys>
        <MenuButton
          label={verify.busy ? t("verifyEmail.saving") : t("verifyEmail.submit")}
          onPress={verify.submit}
          variant="primary"
          loading={verify.busy}
          accessibilityLabel={t("verifyEmail.submit")}
        />
        {user?.emailVerified === false && (
          <FormLink label={t("verifyEmail.resend")} busyLabel={resending ? t("verifyEmail.resending") : undefined} onPress={resend} disabled={resending} />
        )}
      </AccountKeys>
    </AccountPage>
  );
}

const styles = StyleSheet.create({ code: { fontVariant: ["tabular-nums"] } });
