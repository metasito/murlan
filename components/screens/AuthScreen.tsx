import React, { useEffect, useState, useRef } from "react";
import {
  View,
  Text,
  TextInput,
  type TextInputInstance,
  StyleSheet,
  Pressable,
} from "react-native";
import { router, useLocalSearchParams } from "expo-router";
import Ionicons from "@expo/vector-icons/Ionicons";
import { ScreenHeader } from "@/components/ScreenHeader";
import { useAuth } from "@/context/AuthContext";
import { Colors, Hold, IconSize, pressDim, Spacing, TOUCH_TARGET_MIN, Type } from "@/lib/theme";
import { FormField, FormLink, FormNotice, FormRow, fieldStyles } from "@/components/FormField";
import { SegmentedControl } from "@/components/SegmentedControl";
import { MenuLayout } from "@/components/MenuLayout";
import { MenuCard } from "@/components/MenuCard";
import { MenuButton } from "@/components/MenuButton";
import { useTranslation } from "@/lib/i18n";
import { useFormErrors } from "@/lib/useFormErrors";
import { a11yHidden, a11yInvalid, useA11yHint } from "@/lib/a11y";
import { EmptyBlock } from "@/components/StateBlock";
import { authReasonFor, destinationAfterAuth } from "@/lib/authRedirect";
import { useGuardedSubmit, useReturnFocuses } from "@/lib/useGuardedSubmit";
import { useOpenLegalPage } from "@/components/useOpenLegalPage";
import { JESTER } from "@/components/parts/figureModel";
import { Portrait } from "@/components/parts/Portrait";
import { useStandingFit } from "@/components/RatingSummary";
import { PASSWORD_MIN } from "@/shared/passwordLength";
import { USERNAME_MAX, USERNAME_MIN } from "@/shared/username";

type Tab = "login" | "register";

/** Who a name is at the table, which turns up as the name is typed; until there is one, the jester keeps the place. */
function NewFace({ name, w }: { name: string; w: number }) {
  const [shown, setShown] = useState(name);
  useEffect(() => {
    const settled = setTimeout(() => setShown(name), Hold.glance);
    return () => clearTimeout(settled);
  }, [name]);
  return <Portrait name={shown || JESTER} w={w} />;
}

/** Whether registration signed this device in — see AuthContext.register. */
interface CheckEmailState {
  signedIn: boolean;
}

export function AuthScreen() {
  const { t } = useTranslation();
  const { isLandscape, narrow } = useStandingFit();
  const usernameHint = useA11yHint(t("auth.usernameA11yHint"));
  const emailHint = useA11yHint(t("auth.emailA11yHint"));
  const { login, register, user } = useAuth();
  const openLegalPage = useOpenLegalPage();
  const params = useLocalSearchParams<{ notice?: string; next?: string }>();
  const afterAuth = destinationAfterAuth(params.next);
  const reason = authReasonFor(params.next);
  const [tab, setTab] = useState<Tab>("login");
  const passwordHint = useA11yHint(
    tab === "register" ? t("auth.passwordRule", { min: PASSWORD_MIN }) : t("auth.passwordA11yHint")
  );
  const [username, setUsername] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPwd, setShowPwd] = useState(false);
  const errors = useFormErrors(["username", "email", "password"]);
  // Seeded from the query param components/screens/RecoverScreen.tsx returns through, once — a
  // later re-render (a field edit, a tab switch) must not resurrect it after
  // the handler below clears it.
  const [notice, setNotice] = useState<string | null>(() =>
    params.notice === "passwordReset" ? t("auth.passwordResetNotice") : null
  );
  const [checkEmail, setCheckEmail] = useState<CheckEmailState | null>(null);
  const emailRef = useRef<TextInputInstance>(null);
  const pwdRef = useRef<TextInputInstance>(null);
  const usernameReturn = useReturnFocuses(tab === "register" ? emailRef : pwdRef);
  const emailReturn = useReturnFocuses(pwdRef);

  const { busy: loading, submit: handleSubmit, field: submitField } = useGuardedSubmit(async () => {
    errors.dismiss();
    setNotice(null);
    if (!username.trim() || !password.trim() || (tab === "register" && !email.trim())) {
      errors.say(t(tab === "register" ? "auth.missingFieldsRegister" : "auth.missingFields"));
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
      errors.refuse(e, t("auth.unknownError"));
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

  return (
    <MenuLayout scrollable centered={false}>
      <ScreenHeader title={t(tab === "login" ? "auth.tabLogin" : "auth.tabRegister")} />

      <View style={[styles.contentWrapper, isLandscape && styles.contentWrapperWide]}>
        <View style={[styles.header, isLandscape && styles.headerWide]}>
          <NewFace name={username.trim()} w={isLandscape ? (narrow ? FACE_NARROW : FACE_W) : FACE_UPRIGHT} />
          <Text style={styles.subtitle}>
            {reason
              ? reason.key === "auth.joinCodeKept"
                ? t(reason.key, reason.params)
                : t(reason.key)
              : t(tab === "login" ? "auth.subtitle" : "auth.subtitleRegister")}
          </Text>
        </View>

        <MenuCard style={isLandscape ? styles.cardWide : styles.card} >
          {checkEmail ? (
            <View style={styles.checkEmail}>
              {/* Read from the account rather than from what was true when
                  this state was set: returning here after verifying must not
                  still ask for something already done. */}
              <EmptyBlock
                title={t(user?.emailVerified ? "auth.checkEmailVerifiedTitle" : "auth.checkEmailTitle")}
                body={t(user?.emailVerified ? "auth.checkEmailVerifiedBody" : "auth.checkEmailBody")}
              />
              <MenuButton
                label={checkEmail.signedIn ? t("auth.checkEmailContinue") : t("auth.checkEmailBackToSignIn")}
                onPress={continueFromCheckEmail}
                variant="primary"
                accessibilityLabel={
                  checkEmail.signedIn ? t("auth.checkEmailContinue") : t("auth.checkEmailBackToSignIn")
                }
              />
              {!user?.emailVerified && (
                <FormLink
                  label={t("auth.checkEmailVerifyNow")}
                  onPress={() => router.push({ pathname: "/verify-email", params: { email } })}
                />
              )}
            </View>
          ) : (
          <View style={[styles.form, isLandscape && styles.formCompact]}>
            <SegmentedControl
              segments={[
                { key: "login", label: t("auth.tabLogin") },
                { key: "register", label: t("auth.tabRegister") },
              ]}
              selected={tab}
              onSelect={(next: Tab) => { setTab(next); errors.dismiss(); setNotice(null); }}
            />

            {notice && <FormNotice tone="success" text={notice} />}
            <FormRow>
              <FormField
                label={t("auth.usernameLabel")}
                icon="person-outline"
                hint={tab === "register" ? t("auth.usernameRule", { min: USERNAME_MIN, max: USERNAME_MAX }) : undefined}
                error={errors.fields.username}
              >
                  <TextInput
                    style={fieldStyles.input}
                    value={username}
                    onChangeText={(v) => { setUsername(v); errors.dismiss(); }}
                    autoCapitalize="none"
                    autoCorrect={false}
                    autoComplete="username"
                    textContentType="username"
                    {...usernameReturn}
                    accessibilityLabel={t("auth.usernameLabel")}
                    {...usernameHint.props}
                    {...a11yInvalid(!!errors.fields.username)}
                  />
                  {usernameHint.node}
              </FormField>
              {tab === "register" && (
                <FormField label={t("auth.emailLabel")} icon="mail-outline" error={errors.fields.email}>
                    <TextInput
                      ref={emailRef}
                      style={fieldStyles.input}
                      value={email}
                      onChangeText={(v) => { setEmail(v); errors.dismiss(); }}
                      placeholder={t("auth.emailPlaceholder")}
                      placeholderTextColor={Colors.textMuted}
                      autoCapitalize="none"
                      autoCorrect={false}
                      keyboardType="email-address"
                      autoComplete="email"
                      textContentType="emailAddress"
                      {...emailReturn}
                      accessibilityLabel={t("auth.emailLabel")}
                      {...emailHint.props}
                      {...a11yInvalid(!!errors.fields.email)}
                    />
                    {emailHint.node}
                </FormField>
              )}
              <FormField
                label={t("auth.passwordLabel")}
                icon="lock-closed-outline"
                hint={tab === "register" ? t("auth.passwordRule", { min: PASSWORD_MIN }) : undefined}
                error={errors.fields.password}
              >
                  <TextInput
                    ref={pwdRef}
                    style={fieldStyles.input}
                    value={password}
                    onChangeText={(v) => { setPassword(v); errors.dismiss(); }}
                    secureTextEntry={!showPwd}
                    autoCapitalize="none"
                    autoComplete={tab === "login" ? "current-password" : "new-password"}
                    textContentType={tab === "login" ? "password" : "newPassword"}
                    returnKeyType="done"
                    accessibilityLabel={t("auth.passwordLabel")}
                    {...passwordHint.props}
                    {...a11yInvalid(!!errors.fields.password)}
                    {...submitField}
                  />
                  {passwordHint.node}
                  <Pressable
                    onPress={() => setShowPwd((v) => !v)}
                    style={pressDim(styles.eyeBtn)}
                    accessibilityRole="button"
                    accessibilityLabel={showPwd ? t("auth.hidePasswordA11yLabel") : t("auth.showPasswordA11yLabel")}
                  >
                    <Ionicons
                      name={showPwd ? "eye-off-outline" : "eye-outline"}
                      size={IconSize.m}
                      color={Colors.textMuted}
                      {...a11yHidden()}
                    />
                  </Pressable>
              </FormField>
            </FormRow>

            {errors.form && <FormNotice tone="error" text={errors.form} />}

            <View style={styles.actions}>
              <MenuButton
                label={tab === "login" ? t("auth.submitLogin") : t("auth.submitRegister")}
                onPress={handleSubmit}
                variant="primary"
                loading={loading}
                accessibilityLabel={tab === "login" ? t("auth.submitLogin") : t("auth.submitRegister")}
              />
              {tab === "login" ? (
                <FormLink label={t("auth.forgotPassword")} onPress={() => router.push("/recover")} />
              ) : null}
            </View>

            {tab === "login" ? null : (
              <View style={styles.legal}>
                <Text style={styles.legalBody}>{t("legal.agreeOnRegister")}</Text>
                <View style={styles.legalLinks}>
                  <FormLink label={t("legal.terms")} onPress={() => void openLegalPage("terms")} />
                  <FormLink label={t("legal.privacyPolicy")} onPress={() => void openLegalPage("privacy")} />
                </View>
              </View>
            )}
          </View>
          )}
        </MenuCard>
      </View>
    </MenuLayout>
  );
}

const FACE_W = 132;
const FACE_NARROW = 104;
const FACE_UPRIGHT = 84;
const CONTENT_MAX_W = 440;
const WIDE_MAX_W = 860;
const CAPTION_LINE_H = 17;

const styles = StyleSheet.create({
  checkEmail: {
    paddingVertical: Spacing.md,
    gap: Spacing.md,
    alignItems: "center",
  },
  contentWrapper: {
    width: "100%",
    maxWidth: CONTENT_MAX_W,
    alignSelf: "center",
    gap: Spacing.md,
  },
  contentWrapperWide: { maxWidth: WIDE_MAX_W, flexDirection: "row", alignItems: "flex-start", gap: Spacing.xl },
  card: { marginBottom: 0 },
  cardWide: { flex: 3, marginBottom: 0 },
  header: { alignItems: "center", gap: Spacing.sm, marginBottom: Spacing.sm, marginTop: Spacing.xs },
  headerWide: { flex: 1, gap: Spacing.md, marginBottom: 0, marginTop: Spacing.md },
  subtitle: { ...Type.body, textAlign: "center" },
  form: { gap: Spacing.md },
  formCompact: { gap: Spacing.sm },
  // Overlaps the input's right padding (components/FormField.tsx), so the glyph sits where the row's edge would put it.
  eyeBtn: {
    width: TOUCH_TARGET_MIN,
    height: TOUCH_TARGET_MIN,
    alignSelf: "center",
    marginLeft: Spacing.snug - Spacing.wide,
    marginRight: Spacing.wide - Spacing.snug,
    alignItems: "center",
    justifyContent: "center",
  },
  actions: { gap: Spacing.cosy },
  legal: { alignItems: "center" },
  legalBody: { ...Type.caption, lineHeight: CAPTION_LINE_H, textAlign: "center" },
  legalLinks: { flexDirection: "row", flexWrap: "wrap", justifyContent: "center", gap: Spacing.sm },
});
