import native, { type Phone } from "@/modules/murlan-diagnostics";
import session from "@/modules/murlan-audio-session";
import { diag, type DiagRow } from "./index";

export const probe = {
  hostNowMs: (): number | null => native?.hostNowMs() ?? null,
  footprintMb: (): number | null => native?.footprintMb() ?? null,
  outputLatencyMs: (): number | null => session?.outputLatencyMs() ?? null,
  ioBufferMs: (): number | null => session?.ioBufferMs() ?? null,
  inputLatencyMs: (): number | null => native?.inputLatencyMs?.() ?? null,
  canCapture: (): boolean => typeof native?.startCapture === "function",
  startCapture: (mic: boolean): Promise<boolean> => native?.startCapture?.(mic) ?? Promise.resolve(false),
  stopCapture: (): Promise<boolean> => native?.stopCapture?.() ?? Promise.resolve(false),
  startMotion: (): boolean => native?.startMotion?.() ?? false,
  stopMotion: (): void => native?.stopMotion?.(),
  startMeter: (): Promise<void> => native?.startMeter?.() ?? Promise.resolve(),
  countRefreshes: (on: boolean): Promise<void> => native?.countRefreshes?.(on) ?? Promise.resolve(),
  stopMeter: (): Promise<void> => native?.stopMeter?.() ?? Promise.resolve(),
  phone: (): Promise<Phone | null> => native?.phone?.() ?? Promise.resolve(null),
  census: (): Promise<Record<string, number> | null> => native?.census?.() ?? Promise.resolve(null),
  saveReport: (text: string): Promise<void> => native?.saveReport?.(text) ?? Promise.resolve(),
  canShare: (): boolean => typeof native?.shareReport === "function",
  shareReport: (): Promise<boolean> => native?.shareReport?.() ?? Promise.resolve(false),
  sampleSystem(): void {
    const s = native?.systemState?.();
    if (s) diag({ k: "sys", t: performance.now(), ...s });
  },
  drain(): void {
    const rows = native?.drain?.() ?? [];
    if (!native || rows.length === 0) return;
    const offset = performance.now() - native.hostNowMs();
    for (const { host, ...row } of rows) diag({ ...row, t: Number(host) + offset } as unknown as DiagRow);
  },
};
