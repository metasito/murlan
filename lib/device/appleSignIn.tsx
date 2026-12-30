import React, { useEffect, useState, type ReactNode } from "react";
import { ActivityIndicator, StyleSheet, View } from "react-native";
import * as Apple from "expo-apple-authentication";
import { useTranslation } from "@/lib/i18n";
import { Colors, Opacity, Radius } from "@/lib/theme";

/** What Apple hands over about a player, for the server to check. */
export interface AppleProof {
  identityToken: string;
  authorizationCode: string;
}

/** Kept, so that the next screen is laid out for the button from its first frame. */
let answered = false;

/** False on Android, where the package has no native side. */
export function useAppleAvailable(): boolean {
  const [available, setAvailable] = useState(answered);
  useEffect(() => {
    let gone = false;
    Apple.isAvailableAsync().then((yes) => {
      answered = yes;
      if (!gone) setAvailable(yes);
    }, () => {});
    return () => void (gone = true);
  }, []);
  return available;
}

/** Apple's own sheet; null when the player closes it. */
export async function askApple(): Promise<AppleProof | null> {
  try {
    const { identityToken, authorizationCode } = await Apple.signInAsync({ requestedScopes: [Apple.AppleAuthenticationScope.EMAIL] });
    return { identityToken: identityToken!, authorizationCode: authorizationCode! };
  } catch (e) {
    if ((e as { code?: string }).code === "ERR_REQUEST_CANCELED") return null;
    throw e;
  }
}

/** Apple draws it and names it to a reader, in the phone's language. It has no look for a wait or for being out of use, so those are drawn as the gold key's are. */
export function AppleButton({ onPress, waits, disabled }: { onPress: () => void; waits: boolean; disabled: boolean }): ReactNode {
  const { t } = useTranslation();
  if (waits) {
    return (
      <View accessible accessibilityRole="progressbar" accessibilityLabel={t("auth.appleWaiting")} style={[styles.fill, styles.waits, styles.off]}>
        <ActivityIndicator color={Colors.actionInk} />
      </View>
    );
  }
  return (
    <View pointerEvents={disabled ? "none" : "auto"} accessibilityElementsHidden={disabled} style={[styles.fill, disabled && styles.off]}>
      <Apple.AppleAuthenticationButton
        buttonType={Apple.AppleAuthenticationButtonType.CONTINUE}
        buttonStyle={Apple.AppleAuthenticationButtonStyle.WHITE}
        cornerRadius={Radius.key}
        onPress={onPress}
        style={styles.fill}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  waits: { alignItems: "center", justifyContent: "center", borderRadius: Radius.key, backgroundColor: Colors.white },
  off: { opacity: Opacity.disabled },
});
