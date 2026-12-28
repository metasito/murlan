import type { GameState } from "@/lib/game/gameEngine";
import type { ProofProps } from "./surface/model";

export interface BenchContext {
  params: Record<string, string | undefined>;
  /** `points` sets the match a round's ending pays into: with it the table raises the podium. `dealt` shows it as the game does a next round, in a transition. */
  showTable(state: GameState | null, points?: Record<string, number>, dealt?: boolean): Promise<void>;
  showProof?(shot: ProofShot | null): Promise<void>;
  /** `ScreenPace` over the table. */
  showPace?(on: boolean): void;
  /** What the bench page shows as this scenario's result. */
  report?(text: string): void;
  sleep(ms: number): Promise<void>;
  /** Null while the app stayed in front; after it left, waits for it to be back and clears the interruption, so a scenario that pauses and goes on is not recorded as cut. */
  awaitForeground?(): Promise<boolean>;
  /** Opening with `until` (JS time) keeps the window to the first frame that ends past it. */
  frames(on: boolean, until?: number): void;
  /** Arming resolves once the frame loop is running. */
  armFrames(on: boolean): Promise<void>;
  /** Each notice kind's gallery fixtures, by name. */
  gallery: Readonly<Record<string, readonly string[]>>;
  /** One gallery fixture mounted over the table, or none. */
  showNotice(shot: NoticeShot | null): void;
}

export type ProofShot = Pick<ProofProps, "way" | "scene">;

export type NoticeShot = { kind: string; fixture: number };

type Scenario = (ctx: BenchContext) => Promise<void>;

export interface ScenarioOptions {
  /** Screen capture is where the audio-onset rows come from, and it costs frames: only a scenario that reads those rows has it on. */
  capture?: boolean;
}

const scenarios = new Map<string, { run: Scenario; capture: boolean }>();

export function registerBenchScenario(name: string, run: Scenario, options: ScenarioOptions = {}): void {
  scenarios.set(name, { run, capture: options.capture ?? false });
}

/** The frame loop runs for the whole scenario, so each window's first frame has an interval. */
export function registerFramedScenario(name: string, run: Scenario, options?: ScenarioOptions): void {
  registerBenchScenario(
    name,
    async (ctx) => {
      const running = ctx.armFrames(true);
      try {
        await running;
        await run(ctx);
      } finally {
        ctx.frames(false);
        ctx.armFrames(false);
      }
    },
    options
  );
}

export function benchScenarios(): [string, Scenario][] {
  return [...scenarios.entries()].map(([name, { run }]) => [name, run]);
}

export const needsCapture = (name: string): boolean => scenarios.get(name)?.capture ?? false;
