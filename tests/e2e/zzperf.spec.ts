import { test } from "./fixtures";
import { offlineSave, resumeSaved } from "./helpers/offlineSeed";
import { skiaOnSoftware, untilSkiaFelt } from "./helpers/tableTrace";
const HAND = ["3_hearts","4_clubs","5_diamonds","6_spades","7_hearts","8_spades","9_clubs","9_diamonds","10_diamonds","J_hearts","Q_spades","K_clubs","K_diamonds","2_hearts"];
const others = () => { const s = ["spades","hearts","diamonds","clubs"], r = ["3","4","5","6","7","8","9","10","J","Q","K","A","2"]; const all = r.flatMap((x) => s.map((y) => `${x}_${y}`)).filter((c) => !HAND.includes(c)); return [0,1,2].map((i) => all.filter((_, k) => k % 3 === i).slice(0, 11)); };
test.use({ locale: "it-IT", deviceScaleFactor: 2, viewport: { width: 844, height: 390 } });
for (const round of [1, 2]) for (const name of ["old", "inside", "arena", "layers"])
  test(`${name} ${round}`, async ({ page, baseURL }) => {
    test.setTimeout(120_000);
    await page.addInitScript((n) => localStorage.setItem("tbl", n), name);
    await skiaOnSoftware(page);
    await resumeSaved(page, baseURL!, offlineSave({ seats: 4, turn: 1, holding: [HAND, ...others()] }));
    await untilSkiaFelt(page);
    await page.waitForTimeout(300);
    const cdp = await page.context().newCDPSession(page);
    await cdp.send("Performance.enable");
    const read = async () => Object.fromEntries((await cdp.send("Performance.getMetrics")).metrics.map((m) => [m.name, m.value]));
    const a = await read();
    const ms = await page.evaluate(() => new Promise<number>((done) => { const t0 = performance.now(); let n = 0; const f = () => { n++; const t = performance.now() - t0; if (t > 6000) done(t / n); else requestAnimationFrame(f); }; requestAnimationFrame(f); }));
    const b = await read();
    console.log(`PERF ${name} frame=${ms.toFixed(1)}ms busy=${((b.TaskDuration! - a.TaskDuration!) / 6 * 100).toFixed(0)}% script=${((b.ScriptDuration! - a.ScriptDuration!) / 6 * 100).toFixed(0)}%`);
    if (process.env.SHOT_DIR) await page.screenshot({ path: `${process.env.SHOT_DIR}/skia-${name}.png` });
  });
