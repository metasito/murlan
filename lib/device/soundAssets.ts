export const SOUND_FILES = {
  select: () => require("../../assets/sounds/select.mp3") as number,
  select_2: () => require("../../assets/sounds/select_2.mp3") as number,
  select_3: () => require("../../assets/sounds/select_3.mp3") as number,
  select_4: () => require("../../assets/sounds/select_4.mp3") as number,
  play: () => require("../../assets/sounds/play.mp3") as number,
  play_2: () => require("../../assets/sounds/play_2.mp3") as number,
  play_3: () => require("../../assets/sounds/play_3.mp3") as number,
  play_4: () => require("../../assets/sounds/play_4.mp3") as number,
  combo: () => require("../../assets/sounds/combo.mp3") as number,
  combo_2: () => require("../../assets/sounds/combo_2.mp3") as number,
  climb: () => require("../../assets/sounds/climb.mp3") as number,
  run: () => require("../../assets/sounds/run.mp3") as number,
  run_long: () => require("../../assets/sounds/run_long.mp3") as number,
  royal: () => require("../../assets/sounds/royal.mp3") as number,
  pass: () => require("../../assets/sounds/pass.mp3") as number,
  pass_2: () => require("../../assets/sounds/pass_2.mp3") as number,
  bomb: () => require("../../assets/sounds/bomb.mp3") as number,
  deal: () => require("../../assets/sounds/deal.mp3") as number,
  dealt: () => require("../../assets/sounds/dealt.mp3") as number,
  dealt_2: () => require("../../assets/sounds/dealt_2.mp3") as number,
  dealt_3: () => require("../../assets/sounds/dealt_3.mp3") as number,
  dealt_4: () => require("../../assets/sounds/dealt_4.mp3") as number,
  fanned: () => require("../../assets/sounds/fanned.mp3") as number,
  exchange: () => require("../../assets/sounds/exchange.mp3") as number,
  turn: () => require("../../assets/sounds/turn.mp3") as number,
  clock_running_out: () => require("../../assets/sounds/clock_running_out.mp3") as number,
  round_won: () => require("../../assets/sounds/round_won.mp3") as number,
  round_lost: () => require("../../assets/sounds/round_lost.mp3") as number,
  round_neutral: () => require("../../assets/sounds/round_neutral.mp3") as number,
  match_won: () => require("../../assets/sounds/match_won.mp3") as number,
  match_lost: () => require("../../assets/sounds/match_lost.mp3") as number,
  trick_start: () => require("../../assets/sounds/trick_start.mp3") as number,
  trick_win: () => require("../../assets/sounds/trick_win.mp3") as number,
  reject: () => require("../../assets/sounds/reject.mp3") as number,
  seat_fill: () => require("../../assets/sounds/seat_fill.mp3") as number,
  room_full: () => require("../../assets/sounds/room_full.mp3") as number,
  reconnected: () => require("../../assets/sounds/reconnected.mp3") as number,
} as const;

export type SoundFile = keyof typeof SOUND_FILES;

/** The recordings of a sound that repeats through a round, under the one its spec names. */
export const TAKES: Partial<Record<SoundFile, readonly SoundFile[]>> = {
  select: ["select", "select_2", "select_3", "select_4"],
  play: ["play", "play_2", "play_3", "play_4"],
  combo: ["combo", "combo_2"],
  pass: ["pass", "pass_2"],
  dealt: ["dealt", "dealt_2", "dealt_3", "dealt_4"],
};

export interface SoundSpec {
  file: SoundFile;
  gain: number;
  rate?: number;
  vary?: true;
}

const SPECS = {
  select: { file: "select", gain: 1, vary: true },
  deselect: { file: "select", gain: 0.75, rate: 0.9 },
  play: { file: "play", gain: 1, vary: true },
  combo: { file: "combo", gain: 1, vary: true },
  goingOut: { file: "room_full", gain: 0.8, rate: 1.12 },
  /** The going-out's own card, heard landing under `goingOut`. */
  goingOutCard: { file: "play", gain: 0.55 },
  /** The weight under three of a kind, heard with `combo`. */
  comboWeight: { file: "play", gain: 0.6, rate: 0.78 },
  /** One note a card of a straight, on the way up to its landing: an A4, so `climb`'s rates are intervals from it. */
  climb: { file: "climb", gain: 0.38 },
  run: { file: "run", gain: 1 },
  runLong: { file: "run_long", gain: 1 },
  royal: { file: "royal", gain: 1 },
  pass: { file: "pass", gain: 1, vary: true },
  deal: { file: "deal", gain: 1, vary: true },
  dealt: { file: "dealt", gain: 1, vary: true },
  fanned: { file: "fanned", gain: 1 },
  reject: { file: "reject", gain: 0.45, vary: true },
  bomb: { file: "bomb", gain: 1 },
  exchange: { file: "exchange", gain: 1 },
  turn: { file: "turn", gain: 1 },
  clockRunningOut: { file: "clock_running_out", gain: 1 },
  roundWon: { file: "round_won", gain: 1 },
  roundLost: { file: "round_lost", gain: 1 },
  roundNeutral: { file: "round_neutral", gain: 1 },
  matchWon: { file: "match_won", gain: 1 },
  matchLost: { file: "match_lost", gain: 1 },
  trick_start: { file: "trick_start", gain: 0.85 },
  trick_win: { file: "trick_win", gain: 1 },
  trick_win_theirs: { file: "trick_win", gain: 0.7 },
  seat_fill: { file: "seat_fill", gain: 0.8 },
  room_full: { file: "room_full", gain: 0.85 },
  invited: { file: "seat_fill", gain: 0.5 },
  /** One take, so that its pitch is heard to rise. */
  count: { file: "select_2", gain: 0.5 },
  /** The camera between two screens of the menu: the table's own sweep, far off. */
  camera: { file: "trick_start", gain: 0.3 },
  /** Home is there, under the logo that has just landed. */
  opening: { file: "room_full", gain: 0.4 },
  reconnected: { file: "reconnected", gain: 1 },
} as const satisfies Record<string, SoundSpec>;

export type SoundId = keyof typeof SPECS;
export const SOUNDS: Record<SoundId, SoundSpec> = SPECS;
