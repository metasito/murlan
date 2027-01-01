import { updateId } from "expo-updates";

/** Names the JavaScript running, the store build's own or an update's. `scripts/store/crash.mjs` finds its source map by it. */
export const bundleId: string | undefined = updateId?.slice(0, 8);
