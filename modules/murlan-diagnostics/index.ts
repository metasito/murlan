import { requireOptionalNativeModule } from "expo";

export interface MurlanDiagnostics {
  hostNowMs(): number;
  footprintMb(): number;
  /** `cpuMs` is cumulative process CPU time; `thermal` is ProcessInfo.ThermalState (0 nominal … 3 critical); `battery` is 0–1, or -1 when unknown. */
  systemState?(): { battery: number; charging: boolean; thermal: number; lowPower: boolean; maxFps: number; cpuMs: number; gpuMb: number };
  inputLatencyMs?(): number;
  startCapture?(mic: boolean): Promise<boolean>;
  stopCapture?(): Promise<boolean>;
  startMotion?(): boolean;
  stopMotion?(): void;
  drain?(): Record<string, unknown>[];
  /** The rest is in a diagnostics build only (ios/Meter.swift). */
  startMeter?(): Promise<void>;
  stopMeter?(): Promise<void>;
  /** The meter's count of the screen's refreshes, which by itself wakes the main thread at each. On from `startMeter`. */
  countRefreshes?(on: boolean): Promise<void>;
  phone?(): Promise<Phone>;
  census?(): Promise<Record<string, number>>;
  saveReport?(text: string): Promise<void>;
  shareReport?(): Promise<boolean>;
}

export interface Phone {
  /** Apple's own name for it, as "iPhone15,2". */
  model: string;
  system: string;
  cores: number;
  ramMb: number;
  freeDiskMb: number;
  pixelsWide: number;
  pixelsHigh: number;
  maxFps: number;
  brightness: number;
  sinceLaunchMs: number;
  drawablesTimed: boolean;
}

export default requireOptionalNativeModule<MurlanDiagnostics>("MurlanDiagnostics");
