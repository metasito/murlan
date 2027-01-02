// The age the store's account tells, asked only where the law there makes Apple or Google tell it (docs/adr/0039).
// Held in memory for this run of the app: never stored, sent or logged.
import { useSyncExternalStore } from "react";
import { Platform } from "react-native";
import NetInfo from "@react-native-community/netinfo";
import * as AgeRange from "expo-age-range";
import MurlanAgeFeatures from "@/modules/murlan-age-features";

/** What a player confirms at sign-up (`legal.agreeOnRegister`). */
const ACCOUNT_AGE = 13;

let under13 = false;
let answered = false;
const listeners = new Set<() => void>();

async function readUnder13(): Promise<boolean> {
  // A native crash no catch can stop, so Vision Pro is never asked.
  if (MurlanAgeFeatures?.onVision) return false;
  // Anything but a plain yes asks nothing: past this line a player may be shown a prompt.
  const required = Platform.OS === "ios" ? await AgeRange.isEligibleForAgeFeaturesAsync() : await MurlanAgeFeatures?.mandatorySharingAsync();
  if (required !== true) return false;
  const access = await AgeRange.requestAgeSignalsAccessAsync();
  if (access !== null && access !== "SHARED") return false;
  // The law of the place may set other bands than the one asked for. Google's bound is the last age inside the band;
  // Apple's pages say both that and the gate above it, and there a band that ends at 13 is a child's either way.
  const { upperBound } = await AgeRange.requestAgeRangeAsync({ threshold1: ACCOUNT_AGE });
  return typeof upperBound === "number" && upperBound < ACCOUNT_AGE + (Platform.OS === "ios" ? 1 : 0);
}

/** Asks in the background, and again as the connection changes for as long as the question itself failed. */
export function followAgeSignal(): () => void {
  let asking = false;
  return NetInfo.addEventListener(() => {
    if (asking || answered) return;
    asking = true;
    void readUnder13()
      .then(
        (under) => {
          answered = true;
          under13 = under;
          listeners.forEach((fn) => fn());
        },
        (error: { code?: string }) => {
          // A refusal is an answer: asking again would be the prompt again.
          answered = error.code === "ERR_AGE_RANGE_USER_DECLINED";
        }
      )
      .finally(() => (asking = false));
  });
}

function subscribe(fn: () => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

/** The store says this player is under 13. False for every other answer, and for none. */
export function useUnder13(): boolean {
  return useSyncExternalStore(subscribe, () => under13);
}
