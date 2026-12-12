import type { StyleProp, TextStyle } from "react-native";
import Ionicons from "@expo/vector-icons/Ionicons";
import { a11yHidden } from "@/lib/a11y";
import type { NotificationType } from "@/context/NotificationContext";

const ICON: Record<NotificationType, React.ComponentProps<typeof Ionicons>["name"]> = {
  friend_request: "person-add-outline",
  friend_accepted: "people-outline",
  game_invite: "game-controller-outline",
  game_info: "information-circle-outline",
  game_error: "alert-circle-outline",
  afk: "timer-outline",
  connection: "wifi-outline",
};

/** The glyph that names a notification's type, on the banner and on the table alike; a bell for none. */
export function NotificationGlyph({ type, size, color, style }: { type?: NotificationType; size: number; color: string; style?: StyleProp<TextStyle> }) {
  return <Ionicons name={type ? ICON[type] : "notifications-outline"} size={size} color={color} style={style} {...a11yHidden()} />;
}
