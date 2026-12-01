import type { Locator } from "@playwright/test";

/**
 * Whether a press of PASSA would pass. On the viewer's lead the key is operable and refuses, so
 * `isEnabled` alone no longer says; its name does (the refusal is in it, as on GIOCA).
 */
export async function passIsOffered(pass: Locator, timeout: number): Promise<boolean> {
  if (!(await pass.isEnabled({ timeout }))) return false;
  return !/non disponibile/.test((await pass.getAttribute("aria-label", { timeout })) ?? "");
}
