// PROTOTYPE (claude/table-look-proto, never merged): which table look the web build draws, from
// `?look=` on the URL the app was opened at. Kept for the session, since the router drops the
// query by the time a table mounts.
import { Platform } from "react-native";

export type TableLook = "today" | "A" | "B" | "C";

const KEY = "murlan.tableLook";
const LOOKS: readonly TableLook[] = ["today", "A", "B", "C"];

function read(): TableLook {
  if (Platform.OS !== "web" || typeof window === "undefined") return "today";
  try {
    const asked = new URLSearchParams(window.location.search).get("look");
    const named = LOOKS.find((l) => l.toLowerCase() === asked?.toLowerCase());
    if (named) {
      window.sessionStorage.setItem(KEY, named);
      return named;
    }
    const kept = window.sessionStorage.getItem(KEY);
    return LOOKS.find((l) => l === kept) ?? "today";
  } catch {
    return "today";
  }
}

export const TABLE_LOOK: TableLook = read();

/** Every look but today's holds the lamp still and draws the felt once. */
export const STILL_LAMP = TABLE_LOOK !== "today";
