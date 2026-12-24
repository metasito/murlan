import type { BannerOver } from "@/components/bannerPlace";
import NotificationBanner from "@/components/NotificationBanner";
import { useBanner } from "@/context/NotificationContext";

/** The app's banner inside a Modal, which is its own stacking context: the root's cannot paint over it, and what is refused from here would be said behind it. */
export function ModalBanner({ over = "page" }: { over?: BannerOver }) {
  const { notification, dismissNotification } = useBanner();
  return <NotificationBanner notification={notification} onDismiss={dismissNotification} over={over} />;
}
