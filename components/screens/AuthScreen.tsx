import React, { useState, useRef } from "react";
import { Pressable, StyleSheet, Text, TextInput, View, type TextInputInstance } from "react-native";
import { router, useLocalSearchParams } from "expo-router";
import { AccountKeys, AccountPage, AccountSaid, PasswordField } from "@/components/AccountPage";
import { useAuth } from "@/context/AuthContext";
import { Font, FontSize, Menu, pressDim, Spacing, TOUCH_TARGET_MIN, Type } from "@/lib/theme";
import { EmailInput, FormField, FormLink, FormNotice, FormRow, fieldStyles } from "@/components/FormField";
import { Track } from "@/components/parts/Track";
import { usePage } from "@/components/pageFrame";
import { MenuButton } from "@/components/MenuButton";
import { useTranslation } from "@/lib/i18n";
import { useFormErrors } from "@/lib/useFormErrors";
import { a11yHidden, a11yInvalid, useA11yHint } from "@/lib/a11y";
import { authReasonFor, destinationAfterAuth } from "@/lib/authRedirect";
import { useGuardedSubmit, useReturnFocuses } from "@/lib/useGuardedSubmit";
import { useOpenLegalPage } from "@/components/useOpenLegalPage";
import { PASSWORD_MIN } from "@/shared/passwordLength";
import { USERNAME_MAX, USERNAME_MIN } from "@/shared/username";

/** What creating an account agrees to, with the two pages opened from their own names in the sentence. */
function Consent() {
  const { t } = useTranslation();
  const openLegalPage = useOpenLegalPage();
  const pages = [["terms", t("legal.terms")], ["privacy", t("legal.privacyPolicy")]] as const;
  const [before = "", between = "", after = ""] = pages.reduce<string[]>((parts, [, name]) => [...parts.slice(0, -1), ...parts[parts.length - 1]!.split(name)], [t("legal.agreeOnRegister")]);
  const link = ([page, name]: (typeof pages)[number]) => (
    <Pressable onPress={() => void openLegalPage(page)} accessibilityRole="link" accessibilityLabel={name} style={pressDim(styles.link)}>
      <Text style={[styles.consentWords, styles.linkWords]} {...a11yHidden()}>{name}</Text>
    </Pressable>
  );
  return (
    <View testID="consent" style={styles.consent}>
      <Text style={styles.consentWords}>{before}</Text>
      {link(pages[0])}
      <Text style={styles.consentWords}>{between}</Text>
      {link(pages[1])}
      <Text style={styles.consentWords}>{after}</Text>
    </View>
  );
}

/** A page lying down lower than this has not room for three fields, their key and the consent under each other. */
const THREE_FIELDS = 360;

type Tab = "login" | "register";

/** Whether registration signed this device in — see AuthContext.register. */
interface CheckEmailState {
  signedIn: boolean;
}

export function AuthScreen() {
  const { t } = useTranslation();
  const page = usePage();
  const { login, register, user } = useAuth();
  const params = useLocalSearchParams<{ notice?: string; next?: string }>();
  const afterAuth = destinationAfterAuth(params.next);
  const reason = authReasonFor(params.next);
  const [tab, setTab] = useState<Tab>("login");
  const across = tab === "register" && page.lying && page.h < THREE_FIELDS;
  const [username, setUsername] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [unseen, setUnseen] = useState(false);
  const errors = useFormErrors(["username", "email", "password"]);
  // Each field gives its own reason to a reader, wherever the page shows it: a swipe onto a field gives it no focus.
  const usernameHint = useA11yHint(errors.fields.username || t("auth.usernameA11yHint"));
  const emailHint = useA11yHint(errors.fields.email || t("auth.emailA11yHint"));
  // Seeded from the query param components/screens/RecoverScreen.tsx returns through, once — a
  // later re-render (a field edit, a tab switch) must not resurrect it after
  // the handler below clears it.
  const [notice, setNotice] = useState<string | null>(() =>
    params.notice === "passwordReset" ? t("auth.passwordResetNotice") : null
  );
  const [checkEmail, setCheckEmail] = useState<CheckEmailState | null>(null);
  /** The field last typed in, whose rule stands in the place of what the page is for: nothing moves as it comes. */
  const [asked, setAsked] = useState<"username" | "email" | "password" | null>(null);
  const says = (field: typeof asked) => setAsked(tab === "register" ? field : null);
  const emailRef = useRef<TextInputInstance>(null);
  const pwdRef = useRef<TextInputInstance>(null);
  const usernameReturn = useReturnFocuses(tab === "register" ? emailRef : pwdRef);
  const emailReturn = useReturnFocuses(pwdRef);

  const { busy: loading, submit: handleSubmit, field: submitField } = useGuardedSubmit(async () => {
    errors.dismiss();
    setNotice(null);
    const missing = [
      ...(username.trim() ? [] : (["username"] as const)),
      ...(tab === "register" && !email.trim() ? (["email"] as const) : []),
      ...(password.trim() ? [] : (["password"] as const)),
    ];
    if (missing.length > 0) {
      errors.at(missing, t(tab === "register" ? "auth.missingFieldsRegister" : "auth.missingFields"));
      return;
    }
    try {
      if (tab === "login") {
        await login(username.trim(), password);
        router.replace(afterAuth as Parameters<typeof router.replace>[0]);
      } else {
        // #897: the response never says whether the address was free — the
        // client only learns whether *this device* ended up signed in, and
        // either way the person must be told to check their email, not sent
        // straight into the app as if nothing happened. `undefined` means
        // that could not be confirmed (the registration itself already
        // succeeded) — that is an error to retry, never a silent "not
        // signed in".
        const signedIn = await register(username.trim(), password, email.trim());
        if (signedIn === undefined) {
          errors.say(t("auth.unknownError"));
          return;
        }
        // The interstitial still renders underneath, unnavigated away from,
        // for router.back() from /verify-email to land on.
        setCheckEmail({ signedIn: signedIn !== null });
        router.push({ pathname: "/verify-email", params: { email: email.trim() } });
      }
    } catch (e: unknown) {
      errors.refuse(e, t("auth.unknownError"), tab === "login" ? ["username", "password"] : undefined);
    }
  });

  function continueFromCheckEmail() {
    if (checkEmail?.signedIn) {
      router.replace(afterAuth as Parameters<typeof router.replace>[0]);
      return;
    }
    setCheckEmail(null);
    setPassword("");
    setTab("login");
  }

  const tabs = checkEmail ? null : (
    <Track
      views
      options={[
        { value: "login", label: t("auth.tabLogin") },
        { value: "register", label: t("auth.tabRegister") },
      ]}
      value={tab}
      onChange={(next: Tab) => { setTab(next); errors.dismiss(); setNotice(null); setAsked(null); }}
    />
  );

  // Two to a line there is no room under a field: why it was refused is said over them all.
  const refusal = across ? (asked && errors.fields[asked]) || Object.values(errors.fields).find(Boolean) : undefined;
  const under = (field: keyof typeof errors.fields) => ({ error: across ? undefined : errors.fields[field], refused: errors.fields[field] });
  const why = refusal
    ? refusal
    : asked && asked !== "email" && !errors.bad(asked)
    ? t(asked === "username" ? "auth.usernameRule" : "auth.passwordRule", { min: asked === "username" ? USERNAME_MIN : PASSWORD_MIN, max: USERNAME_MAX })
    : reason
      ? reason.key === "auth.joinCodeKept"
        ? t(reason.key, reason.params)
        : t(reason.key)
      : t(tab === "login" ? "auth.subtitle" : "auth.subtitleRegister");
  const title = t(tab === "login" ? "auth.tabLogin" : "auth.tabRegister");

  if (checkEmail) {
    // Read from the account rather than from what was true when this state was set: returning
    // here after verifying must not still ask for something already done.
    const verified = user?.emailVerified;
    const on = t(checkEmail.signedIn ? "auth.checkEmailContinue" : "auth.checkEmailBackToSignIn");
    return (
      <AccountPage title={title} room={reason?.room} name={username.trim()} mood={verified ? "glad" : undefined}>
        <AccountSaid
          title={t(verified ? "auth.checkEmailVerifiedTitle" : "auth.checkEmailTitle")}
          body={t(verified ? "auth.checkEmailVerifiedBody" : "auth.checkEmailBody")}
        >
          <AccountKeys>
            <MenuButton label={on} onPress={continueFromCheckEmail} variant="primary" />
            {!verified && <FormLink label={t("auth.checkEmailVerifyNow")} onPress={() => router.push({ pathname: "/verify-email", params: { email } })} />}
          </AccountKeys>
        </AccountSaid>
      </AccountPage>
    );
  }

  const submit = (
    <MenuButton
      label={t(tab === "login" ? "auth.submitLogin" : "auth.submitRegister")}
      onPress={handleSubmit}
      variant="primary"
      loading={loading}
    />
  );
  const failed = errors.form !== null || Object.keys(errors.fields).length > 0;
  return (
    <AccountPage title={title} tabs={tabs} room={reason?.room} name={username.trim()} mood={unseen ? "shut" : failed ? "sour" : undefined} words={why} alert={!!refusal} lines={tab === "register" && (across || !failed) ? 2 : 1} wide={across}>
      {notice && <FormNotice tone="success" text={notice} />}
      <FormRow across={across}>
        <FormField label={t("auth.usernameLabel")} icon="person-outline" {...under("username")}>
          <TextInput
            style={fieldStyles.labelled}
            value={username}
            onChangeText={(v) => { setUsername(v); errors.dismiss(); }}
            autoCapitalize="none"
            autoCorrect={false}
            autoComplete="username"
            textContentType="username"
            {...usernameReturn}
            onFocus={() => says("username")}
            accessibilityLabel={t("auth.usernameLabel")}
            {...usernameHint.props}
            {...a11yInvalid(errors.bad("username"))}
          />
          {usernameHint.node}
        </FormField>
        {tab === "register" && (
          <FormField label={t("auth.emailLabel")} icon="mail-outline" {...under("email")}>
            <EmailInput
              ref={emailRef}
              value={email}
              onChangeText={(v) => { setEmail(v); errors.dismiss(); }}
              autoComplete="email"
              textContentType="emailAddress"
              {...emailReturn}
              onFocus={() => says("email")}
              accessibilityLabel={t("auth.emailLabel")}
              {...emailHint.props}
              {...a11yInvalid(errors.bad("email"))}
            />
            {emailHint.node}
          </FormField>
        )}
        <PasswordField
          ref={pwdRef}
          label={t("auth.passwordLabel")}
          hint={errors.fields.password || (tab === "register" ? t("auth.passwordRule", { min: PASSWORD_MIN }) : t("auth.passwordA11yHint"))}
          {...under("password")}
          invalid={errors.bad("password")}
          value={password}
          onChangeText={(v) => { setPassword(v); errors.dismiss(); }}
          autoComplete={tab === "login" ? "current-password" : "new-password"}
          textContentType={tab === "login" ? "password" : "newPassword"}
          {...submitField}
          onFocus={() => says("password")}
          onSeen={setUnseen}
        />
        {across && submit}
      </FormRow>
      {errors.form && <FormNotice tone="error" text={errors.form} />}
      {tab === "register" ? (
        <>
          {!across && submit}
          <Consent />
        </>
      ) : (
        <AccountKeys>
          {submit}
          <FormLink label={t("auth.forgotPassword")} onPress={() => router.push("/recover")} />
        </AccountKeys>
      )}
    </AccountPage>
  );
}

const CONSENT_LINE_H = 20;
/** What a name in the sentence lacks of a finger's height, over and under its line. */
const REACH = (TOUCH_TARGET_MIN - CONSENT_LINE_H) / 2;

const styles = StyleSheet.create({
  consent: { flexDirection: "row", flexWrap: "wrap", justifyContent: "center", marginTop: Spacing.xs },
  consentWords: { ...Type.body, lineHeight: CONSENT_LINE_H, color: Menu.line },
  link: { minHeight: TOUCH_TARGET_MIN, minWidth: TOUCH_TARGET_MIN, marginVertical: -REACH, justifyContent: "center" },
  linkWords: { fontFamily: Font.textStrong, fontSize: FontSize.sm, color: Menu.words, textDecorationLine: "underline" },
});
