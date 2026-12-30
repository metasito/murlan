import React, { useEffect, useState, type ReactNode } from "react";
import { StyleSheet } from "react-native";
import * as Apple from "expo-apple-authentication";
import { Radius } from "@/lib/theme";

/** What Apple hands over about a player, for the server to check. */
export interface AppleProof {
  identityToken: string;
  authorizationCode: string;
}

/** False on Android, where the package has no native side. */
export function useAppleAvailable(): boolean {
  const [available, setAvailable] = useState(false);
  useEffect(() => {
    let gone = false;
    Apple.isAvailableAsync().then((yes) => !gone && setAvailable(yes), () => {});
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

/** Apple draws it and names it to a reader, in the phone's language. */
export function AppleButton({ onPress }: { onPress: () => void }): ReactNode {
  return (
    <Apple.AppleAuthenticationButton
      buttonType={Apple.AppleAuthenticationButtonType.CONTINUE}
      buttonStyle={Apple.AppleAuthenticationButtonStyle.WHITE}
      cornerRadius={Radius.key}
      onPress={onPress}
      style={styles.fill}
    />
  );
}

const styles = StyleSheet.create({ fill: { flex: 1 } });
