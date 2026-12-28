import { StyleSheet } from "react-native";
import { GestureHandlerRootView } from "react-native-gesture-handler";
import NotificationBanner from "@/components/NotificationBanner";
import { useBanner } from "@/context/NotificationContext";
import { Layer } from "@/lib/theme";

/** The app's banner inside a Modal, which is its own stacking context: the root's cannot paint over it, and what is refused from here would be said behind it. */
export function ModalBanner() {
  const { notification, dismissNotification } = useBanner();
  // Android hears no gesture in a Modal but under a root of its own.
  return (
    <GestureHandlerRootView style={styles.over} pointerEvents="box-none">
      <NotificationBanner notification={notification} onDismiss={dismissNotification} over="name" />
    </GestureHandlerRootView>
  );
}

const styles = StyleSheet.create({ over: { ...StyleSheet.absoluteFill, zIndex: Layer.banner } });
