import { Platform } from "react-native";
import { registerBenchScenario } from "../bench";
import { diag } from "../index";
import { PROOF_MS, type ProofScene, type ProofWay } from "../surface/model";

const WAYS: ProofWay[] = Platform.OS === "web" ? ["views", "gl", "2d"] : ["views", "skia"];
const SCENES: ProofScene[] = ["deal", "bomb"];
const ROUNDS = 3;
const GAP_MS = 900;
const FLUSH_MS = 250;

/** One deal and one bomb drawn as views and on one surface: what the way of drawing alone costs. */
registerBenchScenario("surfaceProof", async (ctx) => {
  const { showProof } = ctx;
  if (!showProof) throw new Error("this bench has no stage for the proof");
  try {
    for (const way of WAYS) await showProof({ way, scene: "deal" }).then(() => ctx.sleep(PROOF_MS.deal));
    for (let round = 0; round < ROUNDS; round++) {
      for (const way of WAYS) {
        for (const scene of SCENES) {
          await showProof(null);
          await ctx.sleep(GAP_MS);
          await ctx.armFrames(true);
          ctx.frames(true);
          const name = `${scene}, ${way}`;
          diag({ k: "moment", t: performance.now(), name, round, phase: "start", wall: Date.now() });
          await showProof({ way, scene });
          await ctx.sleep(PROOF_MS[scene]);
          diag({ k: "moment", t: performance.now(), name, round, phase: "end", wall: Date.now() });
          ctx.frames(false);
          void ctx.armFrames(false);
          await ctx.sleep(FLUSH_MS);
        }
      }
    }
  } finally {
    ctx.frames(false);
    void ctx.armFrames(false);
    await showProof(null);
  }
});
