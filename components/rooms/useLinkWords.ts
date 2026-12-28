import { useEffect, useState } from "react";
import { useDeviceOffline } from "@/components/OfflineBanner";
import { useOnlineConnection } from "@/context/onlineGameHooks";
import { useTranslation } from "@/lib/i18n";
import { Reading } from "@/lib/theme";

/**
 * What a room says about the line to the server, null while there is one: that it is being made, and past a
 * notice's time what is in its way. `again` asks anew.
 */
export function useLinkWords(): { words: string | null; silent: boolean; again: () => void } {
  const { t } = useTranslation();
  const { connected, retryConnection } = useOnlineConnection();
  const offline = useDeviceOffline();
  const [asked, setAsked] = useState(0);
  const [late, setLate] = useState<number | null>(null);
  useEffect(() => {
    if (connected) return;
    const timer = setTimeout(() => setLate(asked), Reading.notice);
    return () => {
      clearTimeout(timer);
      setLate(null);
    };
  }, [asked, connected]);
  const silent = !connected && (offline || late === asked);
  const words = connected ? null : t(offline ? "offlineBanner.text" : silent ? "home.serverSilent" : "onlineLobby.connecting");
  const again = () => {
    setAsked(asked + 1);
    retryConnection();
  };
  return { words, silent, again };
}
