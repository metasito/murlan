import AsyncStorage from "@react-native-async-storage/async-storage";
import { SETTINGS_BACKUP_KEY, SETTINGS_KEY } from "@/lib/storageKeys";
import { usableSettings } from "@/lib/settingsEnvelope";

/**
 * The stored settings record, unvalidated: each field's owner checks its own. Null when nothing
 * usable is stored in either slot, the envelope is a newer build's, or the read fails, so a caller
 * has one outcome to handle, never a rejection. The provider's own read, with the unknown fields,
 * is context/SettingsContext.tsx.
 */
export async function readStoredSettings(): Promise<Record<string, unknown> | null> {
  try {
    const primary = await AsyncStorage.getItem(SETTINGS_KEY);
    // The backup is read only where it could speak: motion and sound are held back until this answers.
    return usableSettings(primary, null) ?? usableSettings(primary, await AsyncStorage.getItem(SETTINGS_BACKUP_KEY));
  } catch {
    return null;
  }
}
