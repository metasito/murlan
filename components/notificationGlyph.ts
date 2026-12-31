import type { ComponentProps } from "react";
import type Ionicons from "@expo/vector-icons/Ionicons";
import type { NotificationType } from "@/context/NotificationContext";

const ICON: Record<NotificationType, ComponentProps<typeof Ionicons>["name"]> = {
  friend_request: "person-add-outline",
  friend_accepted: "people-outline",
  game_invite: "game-controller-outline",
  game_info: "information-circle-outline",
  done: "checkmark-circle-outline",
  game_error: "alert-circle-outline",
  afk: "timer-outline",
  connection: "cloud-offline-outline",
};

/** The Ionicons glyph that names a notification's type, on the banner and on the table alike; a bell for none. */
export function notificationGlyph(type?: NotificationType): ComponentProps<typeof Ionicons>["name"] {
  return type ? ICON[type] : "notifications-outline";
}
