import React, { useState, useRef } from "react";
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
import { uiFeedback } from "@/lib/device/feedback";
import { ScreenHeader } from "@/components/ScreenHeader";
import { useAuth } from "@/context/AuthContext";
import { Colors, FontSize, Spacing, TOUCH_TARGET_MIN, Type } from "@/lib/theme";
import { FormField, FormNotice, fieldStyles } from "@/components/FormField";
import { MenuLayout } from "@/components/MenuLayout";
import { MenuCard } from "@/components/MenuCard";
import { MenuButton } from "@/components/MenuButton";
import { useTranslation } from "@/lib/i18n";
import { serverErrorMessage } from "@/lib/apiError";
import { a11yHidden, a11yState, useA11yHint } from "@/lib/a11y";
import { EmptyBlock } from "@/components/StateBlock";
import { destinationAfterAuth } from "@/lib/authRedirect";
import { useGuardedSubmit, useReturnFocuses } from "@/lib/useGuardedSubmit";
import { useOpenLegalPage } from "@/components/useOpenLegalPage";

type Tab = "login" | "register";

/** Whether registration signed this device in — see AuthContext.register. */
interface CheckEmailState {
  signedIn: boolean;
}

export default function AuthScreen() {
  const { t } = useTranslation();
  const usernameHint = useA11yHint(t("auth.usernameA11yHint"));
  const emailHint = useA11yHint(t("auth.emailA11yHint"));
  const passwordHint = useA11yHint(t("auth.passwordA11yHint"));
  const { login, register, user } = useAuth();
  const openLegalPage = useOpenLegalPage();
  const params = useLocalSearchParams<{ notice?: string; next?: string }>();
  const afterAuth = destinationAfterAuth(params.next);
  const [tab, setTab] = useState<Tab>("login");
  const [username, setUsername] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPwd, setShowPwd] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Seeded from the query param app/recover.tsx returns through, once — a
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
    setError(null);
    setNotice(null);
    if (!username.trim() || !password.trim() || (tab === "register" && !email.trim())) {
      setError(t(tab === "register" ? "auth.missingFieldsRegister" : "auth.missingFields"));
      return;
    }
    uiFeedback("light");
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
          setError(t("auth.unknownError"));
          return;
        }
        // The interstitial still renders underneath, unnavigated away from,
        // for router.back() from /verify-email to land on.
        setCheckEmail({ signedIn: signedIn !== null });
        router.push({ pathname: "/verify-email", params: { email: email.trim() } });
      }
    } catch (e: unknown) {
      setError(serverErrorMessage(e, t("auth.unknownError")));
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
      <ScreenHeader />

      <View style={styles.contentWrapper}>
        <View style={styles.header}>
          <Text style={styles.title}>MURLAN</Text>
          <Text style={styles.subtitle}>{t("auth.subtitle")}</Text>
        </View>

        <MenuCard style={{ marginBottom: 0 }} padding="sm">
          {checkEmail ? (
            <View style={styles.checkEmail}>
              {/* Read from the account rather than from what was true when
                  this state was set: returning here after verifying must not
                  still ask for something already done. */}
              <EmptyBlock
                icon={user?.emailVerified ? "checkmark-circle-outline" : "mail-outline"}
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
                <MenuButton
                  label={t("auth.checkEmailVerifyNow")}
                  onPress={() => router.push({ pathname: "/verify-email", params: { email } })}
                  variant="ghost"
                  size="sm"
                  accessibilityLabel={t("auth.checkEmailVerifyNow")}
                />
              )}
            </View>
          ) : (
          <>
          <View style={styles.tabs}>
            {(["login", "register"] as Tab[]).map((tabOption) => (
              <Pressable
                key={tabOption}
                onPress={() => { setTab(tabOption); setError(null); setNotice(null); }}
                style={[styles.tabBtn, tab === tabOption && styles.tabActive]}
                accessibilityLabel={tabOption === "login" ? t("auth.tabLogin") : t("auth.tabRegister")}
                {...a11yState({ role: "tab", selected: tab === tabOption })}
              >
                <Text {...a11yHidden()} style={[styles.tabText, tab === tabOption && styles.tabTextActive]}>
                  {tabOption === "login" ? t("auth.tabLogin") : t("auth.tabRegister")}
                </Text>
              </Pressable>
            ))}
          </View>

          <View style={styles.form}>
            {notice && <FormNotice tone="success" text={notice} />}
            <FormField label={t("auth.usernameLabel")} icon="person-outline">
                <TextInput
                  style={fieldStyles.input}
                  value={username}
                  onChangeText={(v) => { setUsername(v); setError(null); }}
                  placeholder={t("auth.usernamePlaceholder")}
                  placeholderTextColor={Colors.textMuted}
                  autoCapitalize="none"
                  autoCorrect={false}
                  autoComplete="username"
                  textContentType="username"
                  {...usernameReturn}
                  accessibilityLabel={t("auth.usernameA11yLabel")}
                  {...usernameHint.props}
                />
                {usernameHint.node}
            </FormField>

            {tab === "register" && (
              <FormField label={t("auth.emailLabel")} icon="mail-outline">
                  <TextInput
                    ref={emailRef}
                    style={fieldStyles.input}
                    value={email}
                    onChangeText={(v) => { setEmail(v); setError(null); }}
                    placeholder={t("auth.emailPlaceholder")}
                    placeholderTextColor={Colors.textMuted}
                    autoCapitalize="none"
                    autoCorrect={false}
                    keyboardType="email-address"
                    autoComplete="email"
                    textContentType="emailAddress"
                    {...emailReturn}
                    accessibilityLabel={t("auth.emailA11yLabel")}
                    {...emailHint.props}
                  />
                  {emailHint.node}
              </FormField>
            )}

            <FormField label={t("auth.passwordLabel")} icon="lock-closed-outline">
                <TextInput
                  ref={pwdRef}
                  style={fieldStyles.input}
                  value={password}
                  onChangeText={(v) => { setPassword(v); setError(null); }}
                  placeholder="••••••"
                  placeholderTextColor={Colors.textMuted}
                  secureTextEntry={!showPwd}
                  autoCapitalize="none"
                  autoComplete={tab === "login" ? "current-password" : "new-password"}
                  textContentType={tab === "login" ? "password" : "newPassword"}
                  returnKeyType="done"
                  accessibilityLabel={t("auth.passwordA11yLabel")}
                  {...passwordHint.props}
                  {...submitField}
                />
                {passwordHint.node}
                <Pressable
                  onPress={() => setShowPwd((v) => !v)}
                  style={styles.eyeBtn}
                  accessibilityRole="button"
                  accessibilityLabel={showPwd ? t("auth.hidePasswordA11yLabel") : t("auth.showPasswordA11yLabel")}
                >
                  <Ionicons
                    name={showPwd ? "eye-off-outline" : "eye-outline"}
                    size={18}
                    color={Colors.textMuted}
                    {...a11yHidden()}
                  />
                </Pressable>
            </FormField>

            {error && <FormNotice tone="error" text={error} />}

            <MenuButton
              label={tab === "login" ? t("auth.submitLogin") : t("auth.submitRegister")}
              onPress={handleSubmit}
              variant="primary"
              loading={loading}
              accessibilityLabel={tab === "login" ? t("auth.submitLogin") : t("auth.submitRegister")}
            />

            {tab === "login" && (
              <MenuButton
                label={t("auth.forgotPassword")}
                onPress={() => router.push("/recover")}
                variant="ghost"
                size="sm"
                accessibilityLabel={t("auth.forgotPassword")}
              />
            )}

            {tab === "register" && (
              <>
                <Text style={styles.hint}>{t("auth.hint")}</Text>
                <Text style={styles.hint}>{t("legal.agreeOnRegister")}</Text>
                <View style={styles.legalLinks}>
                  <MenuButton
                    label={t("legal.terms")}
                    onPress={() => void openLegalPage("terms")}
                    variant="ghost"
                    size="sm"
                    accessibilityLabel={t("legal.terms")}
                  />
                  <MenuButton
                    label={t("legal.privacyPolicy")}
                    onPress={() => void openLegalPage("privacy")}
                    variant="ghost"
                    size="sm"
                    accessibilityLabel={t("legal.privacyPolicy")}
                  />
                </View>
              </>
            )}
          </View>
          </>
          )}
        </MenuCard>
      </View>
    </MenuLayout>
  );
}

const styles = StyleSheet.create({
  checkEmail: {
    paddingVertical: Spacing.md,
    gap: Spacing.md,
    alignItems: "center",
  },
  contentWrapper: {
    width: "100%",
    maxWidth: 480,
    alignSelf: "center",
    gap: Spacing.md,
  },
  header: { alignItems: "center", marginBottom: Spacing.md, marginTop: Spacing.xs },
  title: {
    fontFamily: "Rajdhani_700Bold",
    fontSize: FontSize.hero,
    color: Colors.text,
    letterSpacing: 10,
  },
  subtitle: {
    fontFamily: "Inter_400Regular",
    fontSize: FontSize.xs,
    color: Colors.gold,
    letterSpacing: 3,
    textTransform: "uppercase",
    marginTop: Spacing.slim,
  },
  tabs: { flexDirection: "row", borderBottomWidth: 1, borderBottomColor: Colors.border, marginHorizontal: -Spacing.md, marginTop: -Spacing.md },
  tabBtn: { flex: 1, paddingVertical: Spacing.md, minHeight: TOUCH_TARGET_MIN, alignItems: "center", justifyContent: "center" },
  tabActive: { borderBottomWidth: 2, borderBottomColor: Colors.gold },
  tabText: {
    fontFamily: "Rajdhani_600SemiBold",
    fontSize: FontSize.md,
    color: Colors.textMuted,
    letterSpacing: 0.5,
  },
  tabTextActive: { color: Colors.gold },
  form: { paddingTop: Spacing.md, gap: Spacing.md },
  // Reaches into the row's own padding, so the full target leaves the password row as tall as the email row.
  eyeBtn: { width: TOUCH_TARGET_MIN, height: TOUCH_TARGET_MIN, marginVertical: -Spacing.wide, alignItems: "center", justifyContent: "center" },
  hint: {
    ...Type.caption,
    textAlign: "center",
    lineHeight: 18,
  },
  legalLinks: { flexDirection: "row", flexWrap: "wrap", justifyContent: "center", marginTop: -Spacing.sm },
});
