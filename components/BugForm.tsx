import React, { useState } from "react";
import { StyleSheet, Text, TextInput, View } from "react-native";
import { usePathname } from "expo-router";
import Constants from "expo-constants";
import { MenuButton } from "@/components/MenuButton";
import { MenuFrame } from "@/components/MenuLayout";
import { usePage } from "@/components/pageFrame";
import { ScreenHeader } from "@/components/ScreenHeader";
import { useTextRoom } from "@/components/textRoom";
import { useNotification } from "@/context/NotificationContext";
import { reportablePlatform } from "@/lib/errorReporting";
import { useKeyboardUp } from "@/lib/device/keyboard";
import { useTranslation } from "@/lib/i18n";
import { api } from "@/lib/query-client";
import { Colors, FontSize, Radius, Spacing, Surface, Type } from "@/lib/theme";

/** Room for a couple of sentences without the send button leaving the screen: what there is over a keyboard, and what a page keeps under the field without one. */
const INPUT = { least: 84, most: 260, under: 88 };
const SEND_W = 150;

/** A page in the settings' own place rather than a Modal of its own: the settings are already a Modal, and a second one over it is unreliable on iOS. */
export function BugForm({ text, onText, onSent, onBack }: { text: string; onText: (text: string) => void; onSent: () => void; onBack: () => void }) {
  const { t, locale } = useTranslation();
  const { showNotification, notifyError } = useNotification();
  const [sending, setSending] = useState(false);
  const pathname = usePathname();
  const { h, lying } = usePage();
  const typing = useKeyboardUp();
  const words = useTextRoom();
  const inputH = typing ? INPUT.least : Math.max(INPUT.least, Math.min(INPUT.most, h - INPUT.under * words));

  async function send() {
    // Read before the try. The React Compiler cannot lower a value block —
    // optional chaining included — inside a try statement, and bails the whole
    // component out of memoization when it meets one.
    const appVersion = Constants.expoConfig?.version ?? undefined;
    setSending(true);
    try {
      // The route it was reported from, the build and the locale — all of it
      // about the reporter, none of it about the table. Deliberately no game
      // state: that carries other players' names (#116).
      await api("POST bug-reports", {
        body: { description: text.trim(), screen: pathname, appVersion, platform: reportablePlatform(), locale },
      });
      setSending(false);
      onSent();
      showNotification({ type: "done", title: t("settings.reportBugSentTitle"), brief: t("settings.reportBugSentTitle"), message: t("settings.reportBugSentBody") });
    } catch {
      // Cleared in both branches rather than in a `finally`: the React
      // Compiler cannot lower a try statement with one, and bails the whole
      // component out of memoization if it meets it (tests/ui-rules/reactCompiler).
      setSending(false);
      notifyError(t("settings.reportBugFailedBody"), { title: t("settings.reportBugFailedTitle") });
    }
  }

  return (
    <MenuFrame open header={<ScreenHeader title={t("settings.reportBug")} onBack={onBack} />} style={styles.form}>
      <View style={[styles.line, !lying && styles.under]}>
        <TextInput
          value={text}
          onChangeText={onText}
          multiline
          editable={!sending}
          placeholder={t("settings.reportBugPlaceholder")}
          placeholderTextColor={Colors.textMuted}
          accessibilityLabel={t("settings.reportBugFieldA11yLabel")}
          style={[styles.input, lying && styles.beside, { height: inputH }]}
        />
        <MenuButton
          label={sending ? t("settings.reportBugSending") : t("settings.reportBugSend")}
          accessibilityLabel={t("settings.reportBugSend")}
          onPress={send}
          disabled={sending || text.trim().length === 0}
          size="sm"
          fullWidth={false}
          style={styles.send}
        />
      </View>
      <Text style={styles.prompt}>{t("settings.reportBugPrompt")}</Text>
    </MenuFrame>
  );
}

const styles = StyleSheet.create({
  form: { gap: Spacing.sm },
  line: { flexDirection: "row", alignItems: "flex-end", gap: Spacing.cosy },
  under: { flexDirection: "column" },
  input: {
    ...Type.body,
    alignSelf: "stretch",
    fontSize: FontSize.md,
    color: Colors.text,
    padding: Spacing.cosy,
    borderRadius: Radius.md,
    ...Surface.sunk,
    textAlignVertical: "top",
  },
  beside: { flex: 1 },
  send: { minWidth: SEND_W },
  prompt: { ...Type.body, color: Colors.text },
});
