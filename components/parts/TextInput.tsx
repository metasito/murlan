import type { Ref } from "react";
import { TextInput as NativeTextInput, type TextInputInstance, type TextInputProps } from "react-native";

/** React Native's own, for an app held sideways: Android covers a lying phone with an editor of its own, over the form and all it says, unless each field tells it not to. */
export function TextInput(props: TextInputProps & { ref?: Ref<TextInputInstance> }) {
  return <NativeTextInput disableFullscreenUI {...props} />;
}
