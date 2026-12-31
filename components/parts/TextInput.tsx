import type { Ref } from "react";
import { StyleSheet, TextInput as NativeTextInput, type TextInputInstance, type TextInputProps } from "react-native";

/**
 * React Native's own, laid out on Android as everywhere else. Android covers a lying phone with an editor of its own, over
 * the form and all it says, sets one line of words at the top of its room, and pads a field by its theme, unless told not to.
 */
export function TextInput({ style, ...props }: TextInputProps & { ref?: Ref<TextInputInstance> }) {
  return <NativeTextInput disableFullscreenUI {...props} style={[styles.bare, props.multiline ? styles.lines : styles.line, style]} />;
}

const styles = StyleSheet.create({
  bare: { padding: 0 },
  line: { textAlignVertical: "center" },
  lines: { textAlignVertical: "top" },
});
