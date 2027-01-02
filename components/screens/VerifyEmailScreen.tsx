import React, { useRef, useState } from "react";
import { StyleSheet, View, type TextInputInstance } from "react-native";
import { useLocalSearchParams } from "expo-router";
import { destinationAfterAuth } from "@/lib/authRedirect";
import { leaveFor } from "@/lib/goHome";
import { AccountPage } from "@/components/AccountPage";
import { CardTold, type Said } from "@/components/CardTold";
import { MenuButton } from "@/components/MenuButton";
import { EmailInput, FieldInput, FormField, FormLink } from "@/components/FormField";
import { useAuth } from "@/context/AuthContext";
import { getLocale, useTranslation } from "@/lib/i18n";
import { api } from "@/lib/query-client";
import { a11yInvalid } from "@/lib/a11y";
import { useFormErrors } from "@/lib/useFormErrors";
import { Spacing } from "@/lib/theme";
import { useGuardedSubmit, useReturnFocuses } from "@/lib/useGuardedSubmit";

/**
 * Reachable signed-in or signed-out: the redeem route is public — the code
 * plus the email it was sent to is the credential (server/http/authTokens.ts) —
 * and a player who read the mail on another device may land here with no
 * session on this one at all. The email field is prefilled from the signed-in
 * user or the `email` route param (from a sign-up that signed nobody in) and
 * stays editable: signed out it says whose code this is, and signed in it is
 * where a mistyped address is put right. `next` comes with a sign-up alone:
 * what waits behind it, the code given or left for later.
 */
export function VerifyEmailScreen() {
  const { t } = useTranslation();
  const { user, refreshUser, addEmail } = useAuth();
  const params = useLocalSearchParams<{ email?: string; next?: string }>();
  const onward = () => leaveFor(destinationAfterAuth(params.next));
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
  const under = (field: "email" | "code") => ({ error: errors.fields[field], refused: errors.fields[field] });
  const emailRef = useRef<TextInputInstance>(null);
  const codeRef = useRef<TextInputInstance>(null);
  const emailReturn = useReturnFocuses(codeRef);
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

  // To the address in the field, which becomes the account's own where it is another one.
  const { busy: resending, submit: resend } = useGuardedSubmit(async () => {
    const destination = email.trim();
    if (!destination) {
      errors.at(["email"], t("verifyEmail.missingEmail"));
      return;
    }
    errors.dismiss();
    setNotice(null);
    const send = destination === user?.email ? () => api("POST auth/resend-verification", { body: { locale: getLocale() } }) : () => addEmail(destination);
    try {
      await send();
      setNotice(t("verifyEmail.resendSent", { email: destination }));
    } catch (e: unknown) {
      errors.refuse(e, t("verifyEmail.resendFailed"));
    }
  });

  if (verified) {
    return (
      <AccountPage title={t("verifyEmail.title")} name={user?.username} mood="glad">
        <CardTold title={t("verifyEmail.successTitle")} body={t("verifyEmail.successBody")}>
          <MenuButton label={t("verifyEmail.done")} onPress={onward} variant="primary" />
        </CardTold>
      </AccountPage>
    );
  }
  // The address the code went to, not what is being typed over it.
  const sentTo = params.email || user?.email;
  const said: Said = errors.form ? { text: errors.form, of: "failed" } : notice ? { text: notice, of: "done" } : { text: sentTo ? t("verifyEmail.bodyTo", { email: sentTo }) : t("verifyEmail.body") };
  const emailField = (
    <FormField label={t("auth.emailLabel")} icon="mail-outline" {...under("email")}>
      <EmailInput
        ref={emailRef}
        value={email}
        onChangeText={(v) => { setEmail(v); errors.dismiss(); }}
        {...emailReturn}
        accessibilityLabel={t("auth.emailLabel")}
        {...a11yInvalid(errors.bad("email"))}
        testID="input-verify-email-address"
      />
    </FormField>
  );
  const codeField = (
    <FormField label={t("verifyEmail.codeLabel")} icon="key-outline" {...under("code")}>
      <FieldInput
        ref={codeRef}
        style={styles.code}
        value={code}
        onChangeText={(v) => { setCode(v); errors.dismiss(); }}
        placeholder={t("verifyEmail.codePlaceholder")}
        autoCapitalize="characters"
        autoCorrect={false}
        spellCheck={false}
        autoComplete="one-time-code"
        textContentType="oneTimeCode"
        returnKeyType="done"
        {...verify.field}
        editable={!verify.busy && !resending}
        {...a11yInvalid(errors.bad("code"))}
        accessibilityLabel={t("verifyEmail.codeA11yLabel")}
        testID="input-verify-email-code"
      />
    </FormField>
  );
  const resends = user?.emailVerified === false && <FormLink label={t("verifyEmail.resend")} busyLabel={resending ? t("verifyEmail.resending") : undefined} onPress={resend} disabled={resending} />;
  const later = params.next !== undefined && <FormLink label={t("verifyEmail.later")} onPress={onward} />;
  return (
    <AccountPage
      title={t("verifyEmail.enterTitle")}
      onBack={params.next === undefined ? undefined : onward}
      name={user?.username}
      mood={errors.any ? "sour" : undefined}
      said={said}
      form={{
        fields: [
          { name: "email", ref: emailRef, node: emailField, error: errors.fields.email },
          { name: "code", ref: codeRef, node: codeField, error: errors.fields.code },
        ],
        refused: errors.first,
        submit: { label: verify.busy ? t("verifyEmail.saving") : t("verifyEmail.submit"), a11yLabel: t("verifyEmail.submit"), onPress: verify.submit, loading: verify.busy },
        link: resends || later ? <View style={styles.links}>{resends}{later}</View> : undefined,
      }}
    />
  );
}

const styles = StyleSheet.create({
  code: { fontVariant: ["tabular-nums"] },
  links: { flexDirection: "row", gap: Spacing.sm },
});
