import type { ComponentProps } from "react";
import Ionicons from "@expo/vector-icons/Ionicons";
import { a11yHidden } from "@/lib/a11y";
import { useInk } from "./TableNotice";
import { NotificationGlyph } from "@/components/NotificationGlyph";
import type { NotificationType } from "@/context/NotificationContext";

/** A glyph set as a letter of the plate's run: its size and ink, then the run's tracking. It takes the run's font size, so it is off the icon scale on purpose. */
export function NoticeIcon({ name, testID }: { name: ComponentProps<typeof Ionicons>["name"]; testID?: string }) {
  const { paint, box } = useInk("NoticeIcon");
  return <Ionicons name={name} testID={testID} size={box.fontSize} color={paint.ink} style={{ marginRight: box.tracking }} {...a11yHidden()} />;
}

/** `NoticeIcon`'s letter, of the glyph that names a notification's type. */
export function NoticeTypeIcon({ type }: { type: NotificationType }) {
  const { paint, box } = useInk("NoticeTypeIcon");
  return <NotificationGlyph type={type} size={box.fontSize} color={paint.ink} style={{ marginRight: box.tracking }} />;
}
