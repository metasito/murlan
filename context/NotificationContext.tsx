import React, {
  createContext,
  useContext,
  useState,
  useCallback,
  useEffect,
  useMemo,
  ReactNode,
} from "react";
import { t, translateServerPayload, type ServerPayload } from "@/lib/i18n";
import { useZoom } from "@/lib/device/orientation";
import { Reading } from "@/lib/theme";

export type NotificationType =
  | "friend_request"
  | "friend_accepted"
  | "game_invite"
  | "game_info"
  | "game_error"
  | "afk"
  | "connection";

export interface NotificationData {
  type: NotificationType;
  title: string;
  message: string;
  onPress?: () => void;
  /** How long it stays readable. Defaults to `Reading.notice`. */
  duration?: number;
  /** Stays until pressed or withdrawn, whatever `duration` says. */
  sticky?: boolean;
}

export interface NotificationCommands {
  showNotification: (n: NotificationData) => void;
  /** Takes down this very notification, shown or still waiting. */
  withdrawNotification: (n: NotificationData) => void;
  /** A `game_error` banner titled `common.error` unless `opts.title` says otherwise. */
  notifyError: (message: string, opts?: { title?: string; duration?: number }) => void;
  /** A server refusal in the player's language, as a `game_error` banner. */
  notifyServerError: (payload: ServerPayload) => void;
}

interface BannerValue {
  notification: NotificationData | null;
  dismissNotification: () => void;
  /**
   * The window y a visible banner reaches down to, and 0 when none is up.
   *
   * Measured rather than derived: the height is the message's, and a title
   * with two lines under it is not the same banner as one line.
   */
  bannerBottom: number;
  reportBannerBottom: (bottom: number) => void;
}

export const NOTIFICATION_QUEUE_MAX = 3;

/** How long a notification stays readable, on whichever surface shows it. */
export const noticeDuration = (n: NotificationData): number => n.duration ?? Reading.notice;

const TABLE_TYPES: readonly NotificationType[] = ["game_info", "game_error", "afk", "connection"];

/**
 * Where a notification is shown. A table in view says the game's own news under its pile, clear of every
 * seat; anything social, sticky or carrying an action keeps the banner, the only surface that takes a tap.
 */
export function noticeSurface(n: NotificationData, tableInView: boolean): "table" | "banner" {
  return tableInView && forTable(n) ? "table" : "banner";
}

const forTable = (n: NotificationData) => TABLE_TYPES.includes(n.type) && !n.sticky && !n.onPress;

function createNotifyCommands(
  showNotification: (n: NotificationData) => void,
  withdrawNotification: (n: NotificationData) => void
): NotificationCommands {
  const notifyError: NotificationCommands["notifyError"] = (message, opts) =>
    showNotification({
      type: "game_error",
      title: opts?.title ?? t("common.error"),
      message,
      duration: opts?.duration,
    });
  return {
    showNotification,
    withdrawNotification,
    notifyError,
    notifyServerError: (payload) =>
      notifyError(translateServerPayload(payload), { duration: Reading.notice }),
  };
}

const CommandsContext = createContext<NotificationCommands | null>(null);
const BannerContext = createContext<BannerValue | null>(null);

/** Stable for the provider's life: a banner change never re-renders its consumers. */
export function useNotification(): NotificationCommands {
  const ctx = useContext(CommandsContext);
  if (!ctx) throw new Error("useNotification must be used within NotificationProvider");
  return ctx;
}

export function useBanner(): BannerValue {
  const ctx = useContext(BannerContext);
  if (!ctx) throw new Error("useBanner must be used within NotificationProvider");
  return ctx;
}

/**
 * How far down a visible banner reaches in the caller's own points, for a layout that has to make room.
 *
 * Answers 0 rather than throwing when there is no provider: the banner lives
 * inside the provider too, so no provider means no banner, and a shared layout
 * must not be the reason a screen cannot be rendered on its own — the capture
 * harness and every component test do exactly that.
 */
export function useBannerBottom(): number {
  const zoom = useZoom();
  return (useContext(BannerContext)?.bannerBottom ?? 0) / zoom;
}

type TableValue = {
  notice: NotificationData | null;
  take: (n: NotificationData) => void;
  claimTable: (by: 1 | -1) => void;
};
const TableContext = createContext<TableValue | null>(null);
const noop = () => {};

/**
 * The next notification for a table in view, which the table takes once its note has gone; nothing while
 * `inView` is false, so it waits for the banner instead. No provider, no notice: a table rendered on its own.
 */
export function useTableNotice(inView: boolean): { notice: NotificationData | null; take: (n: NotificationData) => void } {
  const ctx = useContext(TableContext);
  const claimTable = ctx?.claimTable;
  useEffect(() => {
    if (!inView || !claimTable) return;
    claimTable(1);
    return () => claimTable(-1);
  }, [inView, claimTable]);
  return { notice: inView ? (ctx?.notice ?? null) : null, take: ctx?.take ?? noop };
}

export function NotificationProvider({
  accountId,
  children,
}: {
  /** The signed-in account: a queued banner and its `onPress` belong to it alone. */
  accountId?: string;
  children: ReactNode;
}) {
  const [queue, setQueue] = useState<NotificationData[]>([]);

  const [shownAccountId, setShownAccountId] = useState(accountId);
  if (accountId !== shownAccountId) {
    setShownAccountId(accountId);
    setQueue([]);
  }

  const showNotification = useCallback((n: NotificationData) => {
    setQueue((prev) => {
      const same = (q: NotificationData) =>
        q.type === n.type && q.title === n.title && q.message === n.message;
      if (prev.some(same)) return prev;
      // A sticky one stays until pressed, so it waits behind every other rather than holding them back.
      // One on screen keeps its place until read (the effect below), or a banner swaps in under the finger.
      const onScreen = prev[0]?.sticky ? prev.slice(0, 1) : [];
      const next = [...prev.slice(onScreen.length), n];
      const queued = [...onScreen, ...next.filter((q) => !q.sticky), ...next.filter((q) => q.sticky)];
      // The stalest of those waiting behind the shown one go, never a sticky one, which nothing would show again.
      // The table's news and the banner's are trimmed apart, so game news never pushes out a friend's invite.
      const stalest = [true, false].flatMap((table) => {
        const waiting = queued.filter((q) => forTable(q) === table).slice(1);
        const excess = Math.max(0, waiting.length - (NOTIFICATION_QUEUE_MAX - 1));
        return waiting.filter((q) => !q.sticky).slice(0, excess);
      });
      return queued.filter((q) => !stalest.includes(q));
    });
  }, []);

  const withdrawNotification = useCallback((n: NotificationData) => {
    setQueue((prev) => (prev.includes(n) ? prev.filter((q) => q !== n) : prev));
  }, []);

  // Counted, not a flag: one table's cleanup can run after the next one's claim.
  const [tableClaims, setTableClaims] = useState(0);
  const claimTable = useCallback((by: 1 | -1) => setTableClaims((n) => n + by), []);
  // Derived on every render rather than fixed when queued: one the table had no time to take is the banner's
  // once the table goes, as when a refused rejoin tears the table down in the breath that says why.
  const onSurface = (surface: "table" | "banner") => (q: NotificationData) => noticeSurface(q, tableClaims > 0) === surface;
  const notification = queue.find(onSurface("banner")) ?? null;
  const tableNotice = queue.find(onSurface("table")) ?? null;

  // A sticky one on screen is read for a notice's time before a later banner takes its place, then waits behind it.
  const overtaken = notification?.sticky === true && queue.some((q) => !q.sticky && onSurface("banner")(q));
  useEffect(() => {
    if (!overtaken || !notification) return;
    const timer = setTimeout(() => {
      setQueue((prev) => (prev.includes(notification) ? [...prev.filter((q) => q !== notification), notification] : prev));
    }, Reading.notice);
    return () => clearTimeout(timer);
  }, [overtaken, notification]);

  // Keyed on the notification being dismissed, so the two banners that show the
  // same one (root and inside a Modal) drop it once between them.
  const dismissNotification = useCallback(() => {
    if (notification) withdrawNotification(notification);
  }, [notification, withdrawNotification]);

  const [bannerBottom, setBannerBottom] = useState(0);
  // Ignores a repeat of the same value: the banner measures on every layout
  // pass, and re-rendering every screen because it measured the same height
  // again is a re-render per frame of its own slide-in.
  const reportBannerBottom = useCallback((bottom: number) => {
    setBannerBottom((prev) => (Math.abs(prev - bottom) < 1 ? prev : bottom));
  }, []);

  const commands = useMemo(
    () => createNotifyCommands(showNotification, withdrawNotification),
    [showNotification, withdrawNotification]
  );

  const banner = useMemo(
    () => ({
      notification,
      dismissNotification,
      bannerBottom: notification ? bannerBottom : 0,
      reportBannerBottom,
    }),
    [notification, dismissNotification, bannerBottom, reportBannerBottom]
  );

  const table = useMemo(
    () => ({ notice: tableNotice, take: withdrawNotification, claimTable }),
    [tableNotice, withdrawNotification, claimTable]
  );

  return (
    <CommandsContext.Provider value={commands}>
      <BannerContext.Provider value={banner}>
        <TableContext.Provider value={table}>{children}</TableContext.Provider>
      </BannerContext.Provider>
    </CommandsContext.Provider>
  );
}
