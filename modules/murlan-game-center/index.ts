import { requireOptionalNativeModule, type NativeModule } from "expo";

type Events = {
  /** Who is signed in to Game Center, null for nobody; said again whenever that changes. */
  onPlayer: (event: { id: string | null }) => void;
};

export declare class MurlanGameCenter extends NativeModule<Events> {
  /** Asks who is signed in and shows no sign-in of its own; `onPlayer` answers. */
  authenticate(): Promise<void>;
  submitScore(score: number, leaderboardId: string): Promise<void>;
  /** Each as completed. */
  reportAchievements(ids: string[]): Promise<void>;
  /** Opens the dashboard, or the sign-in where one is waiting. False where Game Center offers neither. */
  openDashboard(): Promise<boolean>;
}

export default requireOptionalNativeModule<MurlanGameCenter>("MurlanGameCenter");
