import React, { useEffect, useState, type ComponentProps, type ReactNode, type Ref } from "react";
import { Pressable, StyleSheet, Text, View, type TextInputInstance } from "react-native";
import Ionicons from "@expo/vector-icons/Ionicons";
import { FieldInput, FormField } from "@/components/FormField";
import type { HomeMode } from "@/components/homeMenuModel";
import { MenuLayout } from "@/components/MenuLayout";
import { ASIDE_GAP, HEADER_TABS_H, usePage, type Page } from "@/components/pageFrame";
import { Comes } from "@/components/PageRoom";
import type { Mood } from "@/components/parts/Eyes";
import { JESTER } from "@/components/parts/figureModel";
import { frameWidth, SHADE_FALL, SHADE_H } from "@/components/parts/Frame";
import { Mark } from "@/components/parts/Note";
import { Portrait } from "@/components/parts/Portrait";
import { ScreenHeader } from "@/components/ScreenHeader";
import { useTextRoom } from "@/components/textRoom";
import { a11yGroup, a11yHidden, a11yInvalid, useA11yHint } from "@/lib/a11y";
import { useTranslation } from "@/lib/i18n";
import { Colors, Font, FontSize, Hold, IconSize, Menu, pressDim, Spacing, TOUCH_TARGET_MIN, Type } from "@/lib/theme";

/** The one width of every form, lying down and upright: from one to another only its fields change. */
const COLUMN = { lying: 540, upright: 400 };
/** Upright the face stands over the form as large as that leaves it, and only on a short window beside the words. */
const FACE_UPRIGHT = { beside: 84, over: 110 };
/** What a form of two fields takes with its words and keys, and one of three. */
const FORM_H = { two: 290, three: 390 };
/** A page lying down this low has its keys, and a form of three fields or more its fields, beside each other. */
const LOW = 270;
const LINE_H = 24;

const lowPage = ({ lying, h }: Page): boolean => lying && h < LOW;

/** Who a name is at the table, who turns up as the name is typed; until there is one, the jester keeps the place. */
function Face({ name, w, mood }: { name: string; w: number; mood?: Mood }) {
  const [shown, setShown] = useState(name);
  useEffect(() => {
    const settled = setTimeout(() => setShown(name), Hold.glance);
    return () => clearTimeout(settled);
  }, [name]);
  return <Portrait name={shown || JESTER} w={w} mood={mood} />;
}

/**
 * Every screen about an account: whose it is, large, and beside them in the room itself what is asked, in one column.
 * `words` is what the figure says about it, `failed` or `done` what just came of the whole form, in its place, and `lines` what those may come to, so that nothing moves as they change.
 */
export function AccountPage({ title, tabs, room, name = "", mood, words, failed, done, alert = false, lines = 1, three = false, children }: { title: string; tabs?: ReactNode; room?: HomeMode; name?: string; mood?: Mood; words?: string; failed?: string | null; done?: string | null; /** The words are why the form was refused. */ alert?: boolean; lines?: number; /** The form has three fields. */ three?: boolean; children: ReactNode }) {
  const page = usePage();
  const { lying, spare, w, h } = page;
  const text = useTextRoom();
  const beside = frameWidth(page, SHADE_H * text);
  const over = frameWidth({ w, h: h - (tabs ? HEADER_TABS_H : 0) }, (three ? FORM_H.three : FORM_H.two) * text);
  const large = !lying && over >= FACE_UPRIGHT.over;
  const news = failed || done;
  const told = news || words;
  const refused = alert || !!failed;
  const said = told !== undefined && (
    <View style={[styles.says, { minHeight: lines * LINE_H }, !lying && !large && styles.wordsBeside]}>
      <View style={[styles.news, large && styles.newsUnder]}>
        {news && <View style={styles.mark}><Mark of={failed ? "failed" : "done"} /></View>}
        <Text testID={refused ? "form-error" : undefined} style={[styles.words, large && styles.wordsUnder]} accessibilityRole={refused ? "alert" : undefined} accessibilityLiveRegion={refused || news ? "polite" : undefined}>{told}</Text>
      </View>
    </View>
  );
  return (
    <MenuLayout room={room} open fades={false} header={<ScreenHeader title={title} tabs={tabs} />}>
      <View style={[styles.page, lying && [styles.lying, { minHeight: h }]]}>
        {lying && spare ? (
          <Comes beat="thing" style={[styles.beside, { height: h, paddingBottom: beside * SHADE_FALL }]}><Face name={name} mood={mood} w={beside} /></Comes>
        ) : null}
        <Comes beat="board" style={[styles.column, { maxWidth: lying ? COLUMN.lying : COLUMN.upright }, !lying && styles.columnUpright]}>
          {lying ? said : (
            <View style={large ? styles.standing : styles.introduced}>
              <Face name={name} mood={mood} w={large ? over : FACE_UPRIGHT.beside} />
              {said}
            </View>
          )}
          {children}
        </Comes>
      </View>
    </MenuLayout>
  );
}

/**
 * Where a form says why a field was refused: under it upright, and lying down, where that line would push the keys
 * off the page, over them all in the place of the page's words; first of the field last typed in, `asked`.
 */
export function useRefusals<F extends string>(fields: Partial<Record<F, string>>, asked?: F | null) {
  const { lying } = usePage();
  const refusal = lying ? (asked && fields[asked]) || Object.values<string | undefined>(fields).find(Boolean) : undefined;
  return { refusal, under: (field: F) => ({ error: lying ? undefined : fields[field], refused: fields[field] }) };
}

/** What such a page tells instead of asking, and its keys under it. */
export function AccountSaid({ title, body, children }: { title: string; body: string; children: ReactNode }) {
  return (
    <View style={styles.told}>
      <View style={styles.sentence} {...a11yGroup(`${title}. ${body}`)}>
        <Text style={styles.title} {...a11yHidden()}>{title}</Text>
        <Text style={styles.body} {...a11yHidden()}>{body}</Text>
      </View>
      {children}
    </View>
  );
}

/** The gold key and the quiet way out: under each other, or on a low page side by side. */
export function AccountKeys({ children }: { children: ReactNode }) {
  const low = lowPage(usePage());
  return <View style={low && styles.keysLow}>{React.Children.map(children, (key) => key && <View style={low && styles.key}>{key}</View>)}</View>;
}

/** A password, unseen until its eye is pressed. */
export function PasswordField({ label, hint, error, refused, errorTestID, invalid, ref, onSeen, ...input }: { label: string; hint?: string; error?: string; refused?: string; errorTestID?: string; invalid: boolean; ref?: Ref<TextInputInstance>; /** Whether it is being typed unseen. */ onSeen?: (unseen: boolean) => void } & Omit<ComponentProps<typeof FieldInput>, "style" | "secureTextEntry" | "accessibilityLabel">) {
  const { t } = useTranslation();
  const [shown, setShown] = useState(false);
  const [focused, setFocused] = useState(false);
  const spoken = useA11yHint(hint ?? "");
  const show = () => {
    setShown(!shown);
    onSeen?.(focused && shown);
  };
  return (
    <FormField label={label} icon="lock-closed-outline" error={error} refused={refused} errorTestID={errorTestID}>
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
      <Pressable
        onPress={show}
        style={pressDim(styles.eye)}
        accessibilityRole="button"
        accessibilityLabel={t(shown ? "auth.hidePasswordA11yLabel" : "auth.showPasswordA11yLabel")}
      >
        <Ionicons name={shown ? "eye-off-outline" : "eye-outline"} size={IconSize.m} color={Colors.textMuted} {...a11yHidden()} />
      </Pressable>
    </FormField>
  );
}

const styles = StyleSheet.create({
  page: { flexGrow: 1, justifyContent: "center" },
  lying: { flexDirection: "row", alignItems: "center", gap: ASIDE_GAP },
  beside: { alignSelf: "flex-start", justifyContent: "center" },
  column: { flexGrow: 1, flexShrink: 1, gap: Spacing.sm },
  columnUpright: { flexGrow: 0, width: "100%", alignSelf: "center" },
  introduced: { flexDirection: "row", alignItems: "center", gap: Spacing.md, marginBottom: Spacing.sm },
  standing: { alignItems: "center", gap: Spacing.md, marginBottom: Spacing.sm },
  wordsUnder: { textAlign: "center" },
  news: { flexDirection: "row", alignItems: "center", gap: Spacing.sm },
  newsUnder: { justifyContent: "center" },
  /** As tall as a line, so that nothing moves as it comes. */
  mark: { height: LINE_H, justifyContent: "center" },
  words: { flexShrink: 1, fontFamily: Font.title, fontSize: FontSize.lg, lineHeight: LINE_H, color: Menu.words },
  says: { justifyContent: "flex-end" },
  wordsBeside: { flex: 1, justifyContent: "center" },
  told: { gap: Spacing.md },
  sentence: { gap: Spacing.xs },
  title: { ...Type.heading, color: Menu.words },
  body: { ...Type.body, fontSize: FontSize.md, lineHeight: LINE_H, color: Menu.words },
  keysLow: { flexDirection: "row", alignItems: "center", gap: Spacing.sm },
  key: { flexGrow: 1, flexBasis: 0 },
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
