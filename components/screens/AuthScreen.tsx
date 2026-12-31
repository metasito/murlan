import React, { useCallback, useState, useRef, type ReactNode } from "react";
import { StyleSheet, Text, View, type TextInputInstance } from "react-native";
import { Pressable } from "@/components/parts/Pressable";
import { router, useFocusEffect, useLocalSearchParams } from "expo-router";
import { AccountPage, PasswordField } from "@/components/AccountPage";
import { CardTold, type Said } from "@/components/CardTold";
import { useAuth } from "@/context/AuthContext";
import { Font, FontSize, Menu, pressDim, Spacing, TOUCH_TARGET_MIN, Type } from "@/lib/theme";
import { EmailInput, FieldInput, FormField, FormLink } from "@/components/FormField";
import { Track } from "@/components/parts/Track";
import { AppleStep, useAppleSignIn } from "@/components/screens/AppleStep";
import { MenuButton } from "@/components/MenuButton";
import { useUnder13 } from "@/lib/device/ageSignal";
import { AppleButton } from "@/lib/device/appleSignIn";
import { useFontScale } from "@/lib/device/orientation";
import { useTranslation } from "@/lib/i18n";
import { useFormErrors } from "@/lib/useFormErrors";
import { a11yHidden, a11yInvalid, useA11yHint } from "@/lib/a11y";
import { authReasonFor, destinationAfterAuth } from "@/lib/authRedirect";
import { leaveFor } from "@/lib/goHome";
import { useGuardedSubmit, useReturnFocuses } from "@/lib/useGuardedSubmit";
import { useOpenLegalPage } from "@/components/useOpenLegalPage";
import { PASSWORD_MIN } from "@/shared/passwordLength";
import { USERNAME_MAX, USERNAME_MIN, usernameProblem } from "@/shared/username";

const CONSENT = { line: 16, letter: 0.435 };
const consentWide = (words: string) => words.length * CONSENT.letter * FontSize.sm;
/** What a line of the sentence lacks of a finger's height on either side, taken back from what is there. */
const REACH = (TOUCH_TARGET_MIN - CONSENT.line) / 2;

/** What creating an account agrees to, over the two pages its sentence names, in fewer words where the room is narrow: each opens from its own name, and is a finger tall. `alone` it goes in one line where it can. */
function useConsent(): (w: number, alone?: boolean) => { h: number; node: ReactNode } {
  const { t } = useTranslation();
  const openLegalPage = useOpenLegalPage();
  const text = useFontScale();
  const large = text > 1;
  const said = (sentence: string, terms: string, privacy: string) => {
    const [before = "", rest = ""] = sentence.split(terms);
    const [between = "", after = ""] = rest.split(privacy);
    return { before, terms, between, privacy, after, line: consentWide(sentence) * text, wide: Math.max(consentWide(before.trim()), consentWide(rest) + consentWide(terms)) };
  };
  const whole = said(t("legal.agreeOnRegister"), t("legal.terms"), t("legal.privacyPolicy"));
  const short = said(t("legal.agreeOnRegisterShort"), t("legal.termsShort"), t("legal.privacyShort"));
  return (w, alone = false) => {
    const inOne = alone ? [whole, short].find(({ line }) => line <= w) : undefined;
    const { before, terms, between, privacy, after } = inOne ?? (whole.wide * (alone ? text : 1) <= w ? whole : short);
    const link = (page: "terms" | "privacy", name: string) => (
      <Pressable onPress={() => void openLegalPage(page)} accessibilityRole="link" accessibilityLabel={t(page === "terms" ? "legal.terms" : "legal.privacyPolicy")} style={pressDim(styles.link)}>
        <Text style={[styles.consentWords, styles.linkWords]} {...a11yHidden()}>{name}</Text>
      </Pressable>
    );
    return {
      h: alone ? (inOne ? 1 : 2) * CONSENT.line * text : 2 * CONSENT.line + REACH,
      node: (
        <View testID="consent" style={inOne && styles.inOne}>
          <Text style={styles.consentWords}>{before}</Text>
          <View style={[styles.pages, large && styles.wraps]}>
            {link("terms", terms)}
            <Text style={styles.consentWords}>{between}</Text>
            {link("privacy", privacy)}
            <Text style={styles.consentWords}>{after}</Text>
          </View>
        </View>
      ),
    };
  };
}

type Tab = "login" | "register";

export function AuthScreen() {
  const { t } = useTranslation();
  const { login, register, user, newcomer } = useAuth();
  const params = useLocalSearchParams<{ notice?: string; next?: string }>();
  const afterAuth = destinationAfterAuth(params.next);
  const reason = authReasonFor(params.next);
  const [tab, setTab] = useState<Tab>(params.next && newcomer ? "register" : "login");
  const [username, setUsername] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [unseen, setUnseen] = useState(false);
  const errors = useFormErrors(["username", "email", "password"]);
  // Each field gives its own reason to a reader, wherever the page shows it: a swipe onto a field gives it no focus.
  const usernameHint = useA11yHint(errors.fields.username || (tab === "register" ? t("auth.usernameRule", { min: USERNAME_MIN, max: USERNAME_MAX }) : t("auth.usernameA11yHint")));
  const emailHint = useA11yHint(errors.fields.email || t("auth.emailA11yHint"));
  // Said once as components/screens/RecoverScreen.tsx comes back here with it: a later re-render (a field edit, a
  // tab switch) must not resurrect it after the handler below clears it.
  const [notice, setNotice] = useState<Said | null>(null);
  const [told, setTold] = useState<string>();
  if (params.notice !== told) {
    setTold(params.notice);
    if (params.notice === "passwordReset") setNotice({ text: t("auth.passwordResetNotice"), of: "done" });
    if (params.notice === "sessionEnded") setNotice({ text: t("auth.sessionEndedNotice") });
  }
  /** The account is made and this device is not signed in to it. */
  const [checkEmail, setCheckEmail] = useState(false);
  /** Signing up goes on to the code, not to what waits behind signing in. */
  const signingUp = useRef(false);
  /** The name has been typed in, so what it may be is said in its field. */
  const [naming, setNaming] = useState(false);
  const consent = useConsent();
  const under13 = useUnder13();
  const registers = tab === "register";
  const apple = useAppleSignIn(errors);
  const usernameRef = useRef<TextInputInstance>(null);
  const emailRef = useRef<TextInputInstance>(null);
  const pwdRef = useRef<TextInputInstance>(null);
  const usernameReturn = useReturnFocuses(tab === "register" ? emailRef : pwdRef);
  const emailReturn = useReturnFocuses(pwdRef);

  const { busy: loading, submit: handleSubmit, field: submitField } = useGuardedSubmit(async () => {
    // The keyboard's return key reaches this past the key that is out of use.
    if (apple.busy) return;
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
      } else {
        // #897: the response never says whether the address was free — the
        // client only learns whether *this device* ended up signed in, and
        // either way the person must be told to check their email, not sent
        // straight into the app as if nothing happened. `undefined` means
        // that could not be confirmed (the registration itself already
        // succeeded) — that is an error to retry, never a silent "not
        // signed in".
        signingUp.current = true;
        const signedIn = await register(username.trim(), password, email.trim());
        if (signedIn === undefined) {
          signingUp.current = false;
          errors.say(t("auth.serverSilent"));
          return;
        }
        if (signedIn) {
          router.replace({ pathname: "/verify-email", params: { next: afterAuth } });
          return;
        }
        signingUp.current = false;
        setCheckEmail(true);
        router.push({ pathname: "/verify-email", params: { email: email.trim() } });
      }
    } catch (e: unknown) {
      signingUp.current = false;
      errors.refuse(e, t("auth.unknownError"), tab === "login" ? ["username", "password"] : undefined);
    }
  });

  function backToSignIn() {
    setCheckEmail(false);
    setPassword("");
    setTab("login");
  }

  // Signed in here a moment ago, or before ever coming: nothing is asked either way.
  const signedIn = user !== null && !under13;
  useFocusEffect(useCallback(() => {
    if (signedIn && !signingUp.current) leaveFor(afterAuth);
  }, [signedIn, afterAuth]));

  if (under13) {
    return (
      <AccountPage title={t("auth.under13Title")} room={reason?.room}>
        <CardTold title={t("auth.under13Title")} body={t("auth.under13Body")}>
          <MenuButton label={t("lobby.titleVsBot")} onPress={() => router.replace({ pathname: "/lobby", params: { mode: "bot" } })} variant="primary" />
        </CardTold>
      </AccountPage>
    );
  }

  if (apple.ask) return <AppleStep key={apple.ask.asks} ask={apple.ask} room={reason?.room} consent={consent} onOutcome={apple.settle} onBack={apple.back} />;

  const tabs = checkEmail ? null : (
    <Track
      views
      options={[
        { value: "login", label: t("auth.tabLogin") },
        { value: "register", label: t("auth.tabRegister") },
      ]}
      value={tab}
      onChange={(next: Tab) => { setTab(next); errors.dismiss(); setNotice(null); setNaming(false); }}
    />
  );

  if (checkEmail) {
    return (
      <AccountPage title={t("auth.tabRegister")} room={reason?.room} name={username.trim()}>
        <CardTold title={t("auth.checkEmailTitle")} body={t("auth.checkEmailBody")}>
          <MenuButton label={t("auth.checkEmailVerifyNow")} onPress={() => router.push({ pathname: "/verify-email", params: { email } })} variant="primary" />
          <FormLink label={t("auth.checkEmailBackToSignIn")} onPress={backToSignIn} />
        </CardTold>
      </AccountPage>
    );
  }

  const said: Said | null = errors.form ? { text: errors.form, of: "failed" } : notice ? notice : reason ? { text: reason.key === "auth.joinCodeKept" ? t(reason.key, reason.params) : t(reason.key) } : null;
  const under = (field: "username" | "email" | "password") => ({ error: errors.fields[field], refused: errors.fields[field] });
  const nameRule = registers && naming ? { text: t("auth.usernameRuleShort", { min: USERNAME_MIN, max: USERNAME_MAX }), kept: usernameProblem(username.trim()) === null } : undefined;
  const passwordRule = registers ? { text: t("auth.passwordRuleShort", { min: PASSWORD_MIN }), kept: password.length >= PASSWORD_MIN } : undefined;
  const usernameField = (
    <FormField label={t("auth.usernameLabel")} icon="person-outline" rule={nameRule} {...under("username")}>
      <FieldInput
        ref={usernameRef}
        value={username}
        onChangeText={(v) => { setUsername(v); errors.dismiss(); }}
        autoCapitalize="none"
        autoCorrect={false}
        spellCheck={false}
        autoComplete="username"
        textContentType="username"
        {...usernameReturn}
        onFocus={() => setNaming(true)}
        accessibilityLabel={t("auth.usernameLabel")}
        {...usernameHint.props}
        {...a11yInvalid(errors.bad("username"))}
      />
      {usernameHint.node}
    </FormField>
  );
  const emailField = (
    <FormField label={t("auth.emailLabel")} icon="mail-outline" {...under("email")}>
      <EmailInput
        ref={emailRef}
        value={email}
        onChangeText={(v) => { setEmail(v); errors.dismiss(); }}
        autoComplete="email"
        textContentType="emailAddress"
        {...emailReturn}
        accessibilityLabel={t("auth.emailLabel")}
        {...emailHint.props}
        {...a11yInvalid(errors.bad("email"))}
      />
      {emailHint.node}
    </FormField>
  );
  const passwordField = (
    <PasswordField
      ref={pwdRef}
      label={t("auth.passwordLabel")}
      hint={errors.fields.password || (registers ? t("auth.passwordRule", { min: PASSWORD_MIN }) : t("auth.passwordA11yHint"))}
      rule={passwordRule}
      {...under("password")}
      invalid={errors.bad("password")}
      value={password}
      onChangeText={(v) => { setPassword(v); errors.dismiss(); }}
      autoComplete={registers ? "new-password" : "current-password"}
      textContentType={registers ? "newPassword" : "password"}
      {...submitField}
      onSeen={setUnseen}
    />
  );
  return (
    <AccountPage
      title={t("auth.keeps")}
      tabs={tabs}
      room={reason?.room}
      name={username.trim()}
      mood={unseen ? "shut" : errors.any ? "sour" : undefined}
      said={said}
      foot={registers ? "here" : "elsewhere"}
      form={{
        fields: [
          { name: "username", ref: usernameRef, node: usernameField, error: errors.fields.username, rule: nameRule },
          ...(registers ? [{ name: "email", ref: emailRef, node: emailField, error: errors.fields.email }] : []),
          { name: "password", ref: pwdRef, node: passwordField, error: errors.fields.password, rule: passwordRule },
        ],
        refused: errors.first,
        submit: { label: t(registers ? "auth.submitRegister" : "auth.submitLogin"), onPress: handleSubmit, loading, disabled: apple.busy },
        link: registers ? undefined : <FormLink label={t("auth.forgotPassword")} onPress={() => router.push({ pathname: "/recover", params: { next: params.next } })} />,
        foot: registers ? consent : undefined,
        other: apple.available && <AppleButton waits={apple.busy} disabled={loading} onPress={() => { errors.dismiss(); setNotice(null); void apple.start(); }} />,
        clear: apple.available,
      }}
    />
  );
}

const styles = StyleSheet.create({
  pages: { flexDirection: "row", alignItems: "center", marginVertical: -REACH },
  inOne: { flexDirection: "row", alignItems: "center" },
  wraps: { flexWrap: "wrap" },
  consentWords: { flexShrink: 0, ...Type.body, lineHeight: CONSENT.line, color: Menu.line },
  /** Pressed a little beside its words too, which stand where the sentence has them. */
  link: { minWidth: TOUCH_TARGET_MIN, minHeight: TOUCH_TARGET_MIN, justifyContent: "center", paddingHorizontal: Spacing.sm, marginHorizontal: -Spacing.sm },
  linkWords: { fontFamily: Font.textStrong, fontSize: FontSize.sm, color: Menu.words, textDecorationLine: "underline" },
});
