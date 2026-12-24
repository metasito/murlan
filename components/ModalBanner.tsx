import { usePathname } from "expo-router";
import NotificationBanner from "@/components/NotificationBanner";
import { isTableRoute } from "@/components/tableFrame";
import { useBanner } from "@/context/NotificationContext";

/** The app's banner inside a Modal, which is its own stacking context: the root's cannot paint over it, and what is refused from here would be said behind it. */
export function ModalBanner() {
  const { notification, dismissNotification } = useBanner();
  return <NotificationBanner notification={notification} onDismiss={dismissNotification} onTable={isTableRoute(usePathname())} />;
}
