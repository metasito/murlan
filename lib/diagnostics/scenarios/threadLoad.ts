import { registerFramedScenario } from "../bench";
import { botTable, driveBots } from "../benchTable";
import { diag } from "../index";

// A real bot thinks 1200 ms before it plays; a window reaches the landing scale, the bomb aftermath and the light's way to the next seat.
const STEP_MS = 1400;
const THROW_WINDOW_MS = 1200;
const THROW_FRAMES_MS = 1300;
const FLUSH_MS = 200;

registerFramedScenario("throwStalls", async (ctx) => {
  let closed = Promise.resolve();
  let live = true;
  try {
    await driveBots(ctx, botTable(), STEP_MS, (s) => {
      if (!s.lastPlayedCombination || s.passCount !== 0) return;
      const t = performance.now();
      ctx.frames(true, t + THROW_WINDOW_MS);
      diag({ k: "throw", t });
      closed = ctx.sleep(THROW_FRAMES_MS).then(() => {
        if (live) ctx.frames(false);
      });
    });
    await closed;
    await ctx.sleep(FLUSH_MS);
  } finally {
    live = false;
    ctx.frames(false);
    await ctx.showTable(null);
  }
});
