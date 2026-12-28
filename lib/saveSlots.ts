// The two durable documents the client keeps, wired to AsyncStorage. The
// slot mechanics are lib/durableSlot.ts; each document's codec supplies the
// verdicts — what a newer build wrote, and what is whole enough to rotate.
import AsyncStorage from "@react-native-async-storage/async-storage";
import { AppState } from "react-native";
import { createDurableSlot, type DurableSlot } from "@/lib/durableSlot";
import { decodeOfflineSave } from "@/lib/offlineSave";
import { decodeStoredSettings } from "@/lib/settingsEnvelope";
import {
  OFFLINE_SAVE_BACKUP_KEY,
  OFFLINE_SAVE_KEY,
  SETTINGS_BACKUP_KEY,
  SETTINGS_KEY,
} from "@/lib/storageKeys";

export const offlineSaveSlot = createDurableSlot(
  AsyncStorage,
  { primary: OFFLINE_SAVE_KEY, backup: OFFLINE_SAVE_BACKUP_KEY },
  {
    isProtected: (raw) => {
      const decoded = decodeOfflineSave(raw);
      return decoded.kind === "incompatible" && decoded.cause === "newer";
    },
    isTrusted: (raw) => decodeOfflineSave(raw).kind === "ok",
  }
);

export const settingsSlot = createDurableSlot(
  AsyncStorage,
  { primary: SETTINGS_KEY, backup: SETTINGS_BACKUP_KEY },
  {
    isProtected: (raw) => decodeStoredSettings(raw).kind === "newer",
    isTrusted: (raw) => decodeStoredSettings(raw).kind === "ok",
  }
);

/**
 * Drains a slot when the app leaves the foreground. Writes already start at
 * once, so this only bounds the coalesced tail: whatever is queued when the
 * player switches away is written before the OS can reclaim the process.
 */
export function flushOnBackground(slot: DurableSlot): () => void {
  const sub = AppState.addEventListener("change", (state) => {
    if (state !== "active") void slot.flush();
  });
  return () => sub.remove();
}
