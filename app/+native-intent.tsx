import { systemPath } from "@/lib/deepLink";
import { captureEnabled } from "@/lib/captureRoute";

const DIAGNOSTICS = process.env.EXPO_PUBLIC_DIAGNOSTICS === "1";

export function redirectSystemPath({ path }: { path: string; initial: boolean }) {
  if (DIAGNOSTICS && /^(murlan:\/\/|\/)?bench(\?|$)/.test(path)) return path.replace(/^murlan:\/\//, "/");
  const screen = captureEnabled() && /^murlan:\/\/capture\?screen=(\/[\w-]*)$/.exec(path)?.[1];
  if (screen) return screen;
  if (captureEnabled() && /^(murlan:\/\/|\/)?capture(\?|$)/.test(path)) return `/${path.replace(/^(murlan:\/\/|\/)/, "")}`;
  return systemPath(path);
}
