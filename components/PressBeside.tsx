import React from "react";
import { StyleSheet, View } from "react-native";
import { a11yHidden } from "@/lib/a11y";

/**
 * All of what holds it that nothing else covers, where a press closes what is open.
 *
 * A responder rather than a Pressable: react-native-web gives a Pressable a tab index, and its modal
 * focuses the first element that takes focus, which would be this hidden one.
 */
export function PressBeside({ onPress, testID }: { onPress: () => void; testID?: string }) {
  return (
    <View
      testID={testID}
      style={StyleSheet.absoluteFill}
      onStartShouldSetResponder={() => true}
      // react-native-web offers the press up to any scroll of the page under it, a layout shift's included.
      onResponderTerminationRequest={() => false}
      onResponderRelease={onPress}
      {...a11yHidden()}
    />
  );
}
