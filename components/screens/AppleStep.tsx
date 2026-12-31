import React, { useEffect, useRef, useState, type ComponentProps, type ReactNode } from "react";
import { StyleSheet, View, type TextInputInstance } from "react-native";
import { router } from "expo-router";
import { AccountPage, PasswordField } from "@/components/AccountPage";
import { FieldInput, FormField, FormLink } from "@/components/FormField";
import { useAuth, type AppleOutcome } from "@/context/AuthContext";
import { a11yInvalid, useA11yHint } from "@/lib/a11y";
import { askApple, useAppleAvailable, type AppleProof } from "@/lib/device/appleSignIn";
import { useTranslation } from "@/lib/i18n";
import { Spacing } from "@/lib/theme";
import { useFormErrors } from "@/lib/useFormErrors";
import { useGuardedSubmit } from "@/lib/useGuardedSubmit";
import { USERNAME_MAX, USERNAME_MIN, usernameProblem } from "@/shared/username";

/** Apple said who it is, and the server needs one thing more. */
export interface AppleAsk {
  proof: AppleProof;
  asks: "username" | "password";
}

/** A signal for each request, which is called off as what asked is left: its answer would sign the player in behind them. */
function useCallOff(): () => AbortSignal {
  const last = useRef<AbortController>(null);
  useEffect(() => () => last.current?.abort(), []);
  return () => (last.current = new AbortController()).signal;
}

/** The way in with Apple, up to where the player is in or `ask` stands. `errors` are the form's the button is on. */
export function useAppleSignIn(errors: { say: (text: string) => void; refuse: (e: unknown, fallback: string) => void }) {
  const { t } = useTranslation();
  const { loginWithApple } = useAuth();
  const available = useAppleAvailable();
  const signal = useCallOff();
  const [ask, setAsk] = useState<AppleAsk | null>(null);

  const settle = (proof: AppleProof, outcome: AppleOutcome) => {
    if (outcome === "username" || outcome === "password") return setAsk({ proof, asks: outcome });
    // Signed in, the page is already on its way out: the form in this one's place would call that off and stay.
    if (outcome === "in") return;
    setAsk(null);
    errors.say(t("auth.appleExpired"));
  };
  const { busy, submit: start } = useGuardedSubmit(async () => {
    const off = signal();
    let proof: AppleProof | null;
    try {
      proof = await askApple();
    } catch {
      return errors.say(t("auth.appleFailed"));
    }
    if (!proof) return;
    try {
      settle(proof, await loginWithApple(proof, off));
    } catch (e: unknown) {
      errors.refuse(e, t("auth.unknownError"));
    }
  });
  return { available, ask, busy, start, settle, back: () => setAsk(null) };
}

/** The one thing more: a name for a new account, or the password of the one that has this address already. */
export function AppleStep({ ask: { proof, asks }, room, consent, onOutcome, onBack }: { ask: AppleAsk; room: ComponentProps<typeof AccountPage>["room"]; consent: (w: number, alone?: boolean) => { h: number; node: ReactNode }; onOutcome: (proof: AppleProof, outcome: AppleOutcome) => void; onBack: () => void }) {
  const { t } = useTranslation();
  const { loginWithApple } = useAuth();
  const [value, setValue] = useState("");
  const [unseen, setUnseen] = useState(false);
  const signal = useCallOff();
  const errors = useFormErrors(["username", "password"]);
  const ref = useRef<TextInputInstance>(null);
  const names = asks === "username";
  const error = errors.fields[asks];
  const hint = useA11yHint(error || t("auth.usernameRule", { min: USERNAME_MIN, max: USERNAME_MAX }));

  const { busy, submit, field } = useGuardedSubmit(async () => {
    const typed = names ? value.trim() : value;
    if (!typed.trim()) return errors.at([asks], t(names ? "auth.missingUsername" : "auth.missingPassword"));
    errors.dismiss();
    try {
      onOutcome(proof, await loginWithApple(proof, signal(), { [asks]: typed }));
    } catch (e: unknown) {
      errors.refuse(e, t("auth.unknownError"));
    }
  });

  const typing = { ref, value, onChangeText: (v: string) => { setValue(v); errors.dismiss(); }, ...field };
  const back = <FormLink label={t("auth.checkEmailBackToSignIn")} onPress={onBack} />;
  return (
    <AccountPage
      title={t(names ? "auth.appleNameTitle" : "auth.appleLinkTitle")}
      room={room}
      onBack={onBack}
      name={names ? value.trim() : ""}
      mood={unseen ? "shut" : errors.any ? "sour" : undefined}
      said={errors.form ? { text: errors.form, of: "failed" } : { text: t(names ? "auth.appleNameBody" : "auth.appleLinkBody") }}
      foot={names ? "here" : undefined}
      form={{
        clear: true,
        rows: 2,
        fields: [{
          name: asks,
          ref,
          error,
          node: names ? (
            <FormField label={t("auth.usernameLabel")} icon="person-outline" rule={{ text: t("auth.usernameRuleShort", { min: USERNAME_MIN, max: USERNAME_MAX }), kept: usernameProblem(value.trim()) === null }} error={error} refused={error}>
              <FieldInput
                {...typing}
                autoCapitalize="none"
                autoCorrect={false}
                spellCheck={false}
                autoComplete="username"
                textContentType="username"
                returnKeyType="done"
                accessibilityLabel={t("auth.usernameLabel")}
                {...hint.props}
                {...a11yInvalid(errors.bad("username"))}
              />
              {hint.node}
            </FormField>
          ) : (
            <PasswordField
              {...typing}
              label={t("auth.passwordLabel")}
              hint={error || t("auth.passwordA11yHint")}
              error={error}
              refused={error}
              invalid={errors.bad("password")}
              autoComplete="current-password"
              textContentType="password"
              onSeen={setUnseen}
            />
          ),
        }],
        refused: errors.first,
        submit: { label: t(names ? "auth.submitRegister" : "auth.submitLogin"), onPress: submit, loading: busy },
        link: names ? back : (
          <View style={styles.links}>
            {back}
            <FormLink label={t("auth.forgotPassword")} onPress={() => router.push("/recover")} />
          </View>
        ),
        foot: names ? consent : undefined,
      }}
    />
  );
}

const styles = StyleSheet.create({
  links: { flexDirection: "row", flexWrap: "wrap", alignSelf: "center", justifyContent: "center", columnGap: Spacing.wide },
});
