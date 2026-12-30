import React, { useState, type ComponentProps, type ReactNode, type Ref } from "react";
import { StyleSheet, type TextInputInstance } from "react-native";
import { Pressable } from "@/components/parts/Pressable";
import Ionicons from "@expo/vector-icons/Ionicons";
import { AskCard, useCardPlace, type Asked } from "@/components/AskCard";
import type { Said } from "@/components/CardTold";
import { FieldInput, FormField, type Rule } from "@/components/FormField";
import type { HomeMode } from "@/components/homeMenuModel";
import { MenuLayout } from "@/components/MenuLayout";
import { OneCard } from "@/components/OneCard";
import type { Mood } from "@/components/parts/Eyes";
import { ScreenHeader } from "@/components/ScreenHeader";
import { a11yHidden, a11yInvalid, useA11yHint } from "@/lib/a11y";
import { useTranslation } from "@/lib/i18n";
import { Colors, IconSize, pressDim, Spacing, TOUCH_TARGET_MIN } from "@/lib/theme";

/** Every screen about an account: one framed card, whose it is on the one half and what is asked on the other. `form` asks; without it `children` tell. */
export function AccountPage({ title, tabs, room = "online", name = "", mood, said, form, foot, onBack, children }: { title: string; /** Defaults to leaving the screen. */ onBack?: () => void; tabs?: ReactNode; room?: HomeMode; name?: string; mood?: Mood; said?: Said | null; form?: Asked; foot?: "here" | "elsewhere"; children?: ReactNode }) {
  const place = useCardPlace({ rows: form ? (form.rows ?? 3) : 0, abreast: form?.fields.length, foot });
  return (
    <MenuLayout room={room} open card={place} header={<ScreenHeader bare={place.beside} onBack={onBack} />}>
      {form ? (
        <AskCard place={place} title={title} tabs={tabs} name={name} mood={mood} said={said} form={form} />
      ) : (
        <OneCard place={place} name={name} mood={mood}>{children}</OneCard>
      )}
    </MenuLayout>
  );
}

/** A password, unseen until its eye is pressed. */
export function PasswordField({ label, hint, rule, error, refused, errorTestID, invalid, ref, onSeen, ...input }: { label: string; hint?: string; rule?: Rule; error?: string; refused?: string; errorTestID?: string; invalid: boolean; ref?: Ref<TextInputInstance>; /** Whether it is being typed unseen. */ onSeen?: (unseen: boolean) => void } & Omit<ComponentProps<typeof FieldInput>, "style" | "secureTextEntry" | "accessibilityLabel">) {
  const { t } = useTranslation();
  const [shown, setShown] = useState(false);
  const [focused, setFocused] = useState(false);
  const spoken = useA11yHint(hint ?? "");
  const show = () => {
    setShown(!shown);
    onSeen?.(focused && shown);
  };
  const eye = (
    <Pressable
      onPress={show}
      style={pressDim(styles.eye)}
      accessibilityRole="button"
      accessibilityLabel={t(shown ? "auth.hidePasswordA11yLabel" : "auth.showPasswordA11yLabel")}
    >
      <Ionicons name={shown ? "eye-off-outline" : "eye-outline"} size={IconSize.m} color={Colors.textMuted} {...a11yHidden()} />
    </Pressable>
  );
  return (
    <FormField label={label} icon="lock-closed-outline" rule={rule} error={error} refused={refused} errorTestID={errorTestID} end={eye}>
      <FieldInput
        autoCapitalize="none"
        returnKeyType="done"
        {...input}
        ref={ref}
        secureTextEntry={!shown}
        accessibilityLabel={label}
        {...spoken.props}
        {...a11yInvalid(invalid)}
        onFocus={(e) => {
          setFocused(true);
          onSeen?.(!shown);
          input.onFocus?.(e);
        }}
        onBlur={(e) => {
          setFocused(false);
          onSeen?.(false);
          input.onBlur?.(e);
        }}
      />
      {spoken.node}
    </FormField>
  );
}

const styles = StyleSheet.create({
  // Overlaps the input's right padding (components/FormField.tsx), so the glyph sits where the row's edge would put it.
  eye: {
    width: TOUCH_TARGET_MIN,
    height: TOUCH_TARGET_MIN,
    alignSelf: "center",
    marginLeft: Spacing.snug - Spacing.wide,
    marginRight: Spacing.wide - Spacing.snug,
    alignItems: "center",
    justifyContent: "center",
  },
});
