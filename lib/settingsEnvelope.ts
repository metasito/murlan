// The stored settings document: a versioned envelope around the settings
// record, so a future shape change is a version bump with a decision, not a
// guess at what an old blob meant.
//
// Pure, like lib/offlineSave.ts: encoding, decoding and the decision to trust
// a stored blob live here; the I/O is lib/storedSettings.ts and the writer is
// lib/saveSlots.ts. Field-level validation stays with each field's owner
// (context/SettingsContext.tsx) — this layer only vouches for the envelope,
// and passes the record through whole so fields this build does not know
// survive its writes instead of being silently dropped.

/** Bumped whenever the envelope or the record's shape changes incompatibly. */
export const SETTINGS_VERSION = 1;

export type SettingsDecode =
  | { kind: "none" }
  | { kind: "corrupt" }
  /** Written by a newer build: refuse it and keep it, never overwrite it. */
  | { kind: "newer" }
  | { kind: "ok"; settings: Record<string, unknown> };

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

export function encodeStoredSettings(settings: Record<string, unknown>): string {
  return JSON.stringify({ version: SETTINGS_VERSION, settings });
}

export function decodeStoredSettings(raw: string | null): SettingsDecode {
  if (!raw) return { kind: "none" };
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return { kind: "corrupt" };
  }
  if (!isRecord(parsed)) return { kind: "corrupt" };
  // Builds before the envelope wrote the record bare. That is version 0 by
  // shape: read it as the record, and the next write envelopes it. A bare
  // record cannot be mistaken for an envelope — it has no numeric `version`
  // beside a record `settings`, because no setting has either name.
  if (typeof parsed.version !== "number" || !isRecord(parsed.settings)) {
    return "version" in parsed || "settings" in parsed
      ? { kind: "corrupt" }
      : { kind: "ok", settings: parsed };
  }
  if (parsed.version > SETTINGS_VERSION) return { kind: "newer" };
  if (parsed.version !== SETTINGS_VERSION) return { kind: "corrupt" };
  return { kind: "ok", settings: parsed.settings };
}

/**
 * The record to go by: the first copy's, or the backup's where that one is missing or corrupt. Null
 * where neither has one, and where the first is a newer build's, whose backup is older than it.
 */
export function usableSettings(primary: string | null, backup: string | null): Record<string, unknown> | null {
  const first = decodeStoredSettings(primary);
  const decoded = first.kind === "ok" || first.kind === "newer" ? first : decodeStoredSettings(backup);
  return decoded.kind === "ok" ? decoded.settings : null;
}
