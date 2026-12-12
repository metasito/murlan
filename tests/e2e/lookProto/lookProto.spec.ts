// PROTOTYPE: plays the seeded round under each `?look=`, recording it (LOOK_MODE=record) or measuring it at a
// 4x CPU throttle (LOOK_MODE=measure). Run: LOOK_URL=http://localhost:5077 npx playwright test -c tests/e2e/lookProto/lookProto.config.ts
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { test, expect, type Browser, type Page } from "@playwright/test";
import { encodeOfflineSave } from "../../../lib/offlineSave.ts";
import { OFFLINE_SAVE_KEY, TUTORIAL_SEEN_KEY } from "../../../lib/storageKeys.ts";
import { cards, offlineSave } from "../helpers/offlineSeed.ts";
import { cardLabel, YOUR_TURN_PREFIX } from "../helpers/labels.ts";
import { labelSelector, toggle } from "../helpers/bot.ts";
import { tap } from "../helpers/press.ts";
import { HAND_CARDS, TABLE, TABLE_STATE } from "../helpers/selectors.ts";
import { traced } from "../helpers/restTrace.ts";
import { HOLDING, VIEWER_PLAYS } from "./script.ts";

const OUT = process.env.LOOK_OUT ?? path.resolve("look-out");
const MODE = process.env.LOOK_MODE ?? "record";
const LOOKS = (process.env.LOOKS ?? "today,A,B,C").split(",");
const VIEWPORT = { width: 844, height: 390 };

const SAVE = encodeOfflineSave(offlineSave({ seats: 4, holding: HOLDING }));

async function open(browser: Browser, look: string, video: boolean): Promise<{ page: Page; t0: number }> {
  const context = await browser.newContext({
    viewport: VIEWPORT,
    deviceScaleFactor: video ? 2 : 3,
    locale: "it-IT",
    reducedMotion: "no-preference",
    ...(video ? { recordVideo: { dir: path.join(OUT, "raw", look), size: VIEWPORT } } : {}),
  });
  const t0 = Date.now();
  const page = await context.newPage();
  await page.addInitScript(
    ([k1, v1, k2]) => {
      window.localStorage.setItem(k1!, v1!);
      window.localStorage.setItem(k2!, "1");
    },
    [OFFLINE_SAVE_KEY, SAVE, TUTORIAL_SEEN_KEY]
  );
  await page.goto(`/?look=${look}`);
  const resume = page.getByRole("button", { name: "Riprendi partita" });
  await resume.waitFor({ state: "visible", timeout: 60_000 });
  await resume.click();
  await page.locator(TABLE).waitFor({ timeout: 30_000 });
  // The fallback felt leaves once Skia has drawn; a still look keeps it for good.
  if (look === "today") await page.locator('[data-testid="felt-fallback"]').waitFor({ state: "detached", timeout: 30_000 });
  else expect(await page.locator("canvas").count(), "a still look draws the baked felt and the burst canvas alone").toBe(2);
  return { page, t0 };
}

const viewerTurn = (page: Page) => page.locator(`${TABLE}[${TABLE_STATE}^="${YOUR_TURN_PREFIX}"]`).waitFor({ timeout: 60_000 });

async function play(page: Page, ids: string[]): Promise<void> {
  for (const card of cards(ids)) {
    const ok = await toggle(page, page.locator(`${HAND_CARDS}${labelSelector(cardLabel(card))}`));
    expect(ok, `selects ${card.id}`).toBe(true);
  }
  await tap(page, page.locator('[data-testid="btn-gioca"]'));
}

test.describe.configure({ mode: "serial" });

for (const look of LOOKS) {
  test(`${MODE} ${look}`, async ({ browser }) => {
    mkdirSync(OUT, { recursive: true });
    if (MODE === "record") {
      const { page, t0 } = await open(browser, look, true);
      const marks: Record<string, number> = { table: (Date.now() - t0) / 1000 };
      await viewerTurn(page);
      // fixed wait on purpose: a still moment at rest before the first play
      await page.waitForTimeout(2500);
      for (const [i, ids] of VIEWER_PLAYS.entries()) {
        await viewerTurn(page);
        if (i > 0) await page.waitForTimeout(600);
        marks[`play${i}`] = (Date.now() - t0) / 1000;
        await play(page, ids);
      }
      await page.getByText(/Nuovo round|Prossimo round|Classifica|Round/i).first().waitFor({ timeout: 60_000 }).catch(() => {});
      // fixed wait on purpose: the round's end plays out on camera
      await page.waitForTimeout(7000);
      marks.end = (Date.now() - t0) / 1000;
      await page.screenshot({ path: path.join(OUT, `${look}-end.png`) });
      await page.context().close();
      writeFileSync(path.join(OUT, `${look}-marks.json`), JSON.stringify(marks));
      return;
    }

    // measure
    const { page } = await open(browser, look, false);
    const cdp = await page.context().newCDPSession(page);
    const browserCdp = await browser.newBrowserCDPSession();
    await cdp.send("Performance.enable");
    const metrics = async () => {
      const { metrics: all } = await cdp.send("Performance.getMetrics");
      const of = (n: string) => all.find((m) => m.name === n)?.value ?? 0;
      const { processInfo } = await browserCdp.send("SystemInfo.getProcessInfo");
      return { at: Date.now(), task: of("TaskDuration"), cpu: processInfo.filter((p) => p.type === "renderer").reduce((n, p) => n + p.cpuTime, 0), gpu: processInfo.filter((p) => p.type === "GPU").reduce((n, p) => n + p.cpuTime, 0) };
    };
    await cdp.send("Emulation.setCPUThrottlingRate", { rate: 4 });
    await viewerTurn(page);
    // fixed wait on purpose: the turn's own entrance and the lamp's glide finish before rest is measured
    await page.waitForTimeout(5000);
    await page.screenshot({ path: path.join(OUT, `${look}-rest.png`) });
    let a!: Awaited<ReturnType<typeof metrics>>, b!: typeof a;
    const { events } = await traced(page, async () => {
      a = await metrics();
      // fixed wait on purpose: the window is the measurement
      await page.waitForTimeout(5000);
      b = await metrics();
    });
    const s = (b.at - a.at) / 1000;
    const count = (name: string) => events.filter((e) => e.name === name).length;
    const running = await page.evaluate(() => document.getAnimations().filter((x) => x.playState === "running").length);
    const rest = {
      drawnFramesPerS: +(count("DrawFrame") / s).toFixed(1),
      rafPerS: +(count("FireAnimationFrame") / s).toFixed(1),
      mainMsPerS: +(((b.task - a.task) * 1000) / s).toFixed(1),
      rendererCpuMsPerS: +(((b.cpu - a.cpu) * 1000) / s).toFixed(1),
      gpuMsPerS: +(((b.gpu - a.gpu) * 1000) / s).toFixed(1),
      runningAnimations: running,
    };

    // A turn: the viewer leads, three bots answer.
    await page.evaluate(() => {
      const rec = { times: [] as number[], running: true };
      (window as unknown as { __rec: typeof rec }).__rec = rec;
      const tick = (t: number) => {
        rec.times.push(t);
        if (rec.running) requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
    });
    const ta = await metrics();
    await play(page, VIEWER_PLAYS[0]!);
    await viewerTurn(page);
    const tb = await metrics();
    const frames = await page.evaluate(() => {
      const rec = (window as unknown as { __rec: { times: number[]; running: boolean } }).__rec;
      rec.running = false;
      const gaps = rec.times.slice(1).map((t, i) => t - rec.times[i]!).sort((x, y) => x - y);
      const span = (rec.times.at(-1)! - rec.times[0]!) / 1000;
      return { fps: +(gaps.length / span).toFixed(1), p95: +gaps[Math.floor(gaps.length * 0.95)]!.toFixed(1), janky: gaps.filter((g) => g > 33.4).length, seconds: +span.toFixed(1) };
    });
    const ts = (tb.at - ta.at) / 1000;
    const turn = { ...frames, mainMsPerS: +(((tb.task - ta.task) * 1000) / ts).toFixed(1), rendererCpuMsPerS: +(((tb.cpu - ta.cpu) * 1000) / ts).toFixed(1) };
    const report = { look, throttle: 4, rest, turn };
    console.log(JSON.stringify(report));
    writeFileSync(path.join(OUT, `${look}-measure.json`), JSON.stringify(report, null, 2));
    await page.context().close();
  });
}
