import * as Updates from "expo-updates";
import { openStore } from "@/lib/storeListing";

/** Loads the update published for this build. False when there is none, or none can be had. */
async function loadPublished(): Promise<boolean> {
  // Off in development, where each call below rejects.
  if (!Updates.isEnabled) return false;
  try {
    if (!(await Updates.checkForUpdateAsync()).isAvailable || !(await Updates.fetchUpdateAsync()).isNew) return false;
    await Updates.reloadAsync();
    return true;
  } catch {
    return false;
  }
}

/** The published update first, since the store may hold nothing newer than this build; else its store page. */
export async function getUpdate(): Promise<void> {
  if (!(await loadPublished())) await openStore();
}
