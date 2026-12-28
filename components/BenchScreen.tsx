import React, { startTransition, useCallback, useEffect, useRef, useState } from "react";
import { AppState, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { router, useLocalSearchParams } from "expo-router";
import { useKeepAwake } from "expo-keep-awake";
import { GameTable } from "@/components/GameTable";
import { NOTICE_GALLERY, type NoticeFixture } from "@/components/table/notices/gallery";
import type { NoticeKind } from "@/components/table/noticeModel";
import { NoticeSource } from "@/components/table/TableNotice";
import type { GameState } from "@/lib/game/gameEngine";
import { Colors, FontSize, Layer, pressDim, Spacing, TOUCH_TARGET_MIN, Type } from "@/lib/theme";
import { diag } from "@/lib/diagnostics";
import { benchTargetHost } from "@/lib/diagnostics/benchLaunch";
import { MAX_STARTS, freshProgress, loadProgress, saveProgress } from "@/lib/diagnostics/benchProgress";
import { recorder } from "@/lib/diagnostics/recorder";
import { benchScenarios, needsCapture, type BenchContext, type NoticeShot, type ProofShot } from "@/lib/diagnostics/bench";
import { benchBuild } from "@/lib/diagnostics/build";
import { FrameProbe, armFrames, recordFrames } from "@/lib/diagnostics/FrameProbe";
import { startJsLag } from "@/lib/diagnostics/jsLag";
import { Figures } from "@/lib/diagnostics/Figures";
import { ProofStage, ScreenPace } from "@/lib/diagnostics/surface";
import { probe } from "@/lib/diagnostics/probe";
import "@/lib/diagnostics/scenarios";

const TABLE_TEST = "effectsOnOff";
const COPY = { runAll: "Run all (50 minutes)", table: "Effects on and off (6 minutes)", refused: (host: string) => `Bench refused host "${host}": use the PC's dotted IPv4 address.` } as const;

const BENCH_TARGET = 21;

const GALLERY = Object.fromEntries(Object.entries(NOTICE_GALLERY).map(([kind, fixtures]) => [kind, fixtures.map((f) => f.name)]));

/** Its own state, so a fixture shown or hidden renders the fixture alone and never the table beneath. */
function GalleryStage({ bind }: { bind: (show: (shot: NoticeShot | null) => void) => void }) {
  const [shot, setShot] = useState<NoticeShot | null>(null);
  useEffect(() => bind(setShot), [bind]);
  if (!shot) return null;
  const fixture = (NOTICE_GALLERY[shot.kind as NoticeKind] as NoticeFixture[])[shot.fixture];
  return (
    <View pointerEvents="none" style={styles.stage}>
      <NoticeSource.Provider value="gallery">{fixture.render(1)}</NoticeSource.Provider>
    </View>
  );
}

/** Module-wide: a second screen instance, e.g. the link opened over an icon-started run, must not start a second run. */
let benchRunning = false;

/** Outside the component: the React Compiler bails out on a `try` holding a conditional or a `finally`. */
async function latched(stop: () => void, wanted: () => boolean, body: () => Promise<void>) {
  while (benchRunning && wanted()) await new Promise((r) => setTimeout(r, 500));
  if (benchRunning || !wanted()) return;
  benchRunning = true;
  try {
    await body();
  } catch (e) {
    console.error("bench run failed", e);
  } finally {
    stop();
    benchRunning = false;
  }
}

const away = () => AppState.currentState === "background" || AppState.currentState === "inactive";

/** Resolves once the app is in front again and has stayed there a second, or at once when the screen is gone. */
async function foreground(alive: { current: boolean }) {
  while (alive.current) {
    if (!away()) {
      await new Promise((r) => setTimeout(r, 1000));
      if (!away()) return;
    }
    await new Promise((r) => setTimeout(r, 500));
  }
}


/** The game's own keep their identity: made anew here, they would have the hand redraw on every move. */
const nothing = () => {};
const quit = () => router.replace("/bench");
const BENCH_RESULT = { onContinue: nothing };

const captureFailed = (phase: "start" | "stop") => (e: unknown) => {
  diag({ k: "capture", t: performance.now(), phase, error: String(e) });
  return false;
};

export function BenchScreen() {
  useKeepAwake();
  const params = useLocalSearchParams<Record<string, string>>();
  const [table, setTable] = useState<{ state: GameState | null; points?: Record<string, number>; proof?: ProofShot }>({ state: null });
  const [pace, setPace] = useState(false);
  const [refused, setRefused] = useState<string | null>(null);
  const [results, setResults] = useState<Record<string, string>>({});
  const shown = useRef<() => void>(() => {});
  const autoRan = useRef(false);
  const alive = useRef(true);
  const interrupted = useRef(false);
  const stopJs = useRef<(() => void) | null>(null);
  const drain = useRef<ReturnType<typeof setInterval> | null>(null);
  const showNotice = useRef<(shot: NoticeShot | null) => void>(() => {});
  const bindStage = useCallback((show: (shot: NoticeShot | null) => void) => {
    showNotice.current = show;
  }, []);

  const stopDrain = useCallback(() => {
    if (drain.current) clearInterval(drain.current);
    drain.current = null;
  }, []);
  useEffect(() => stopDrain, [stopDrain]);
  useEffect(() => {
    alive.current = true;
    const sub = AppState.addEventListener("change", (s) => {
      if (s === "background" || s === "inactive") interrupted.current = true;
    });
    return () => {
      alive.current = false;
      shown.current();
      sub.remove();
    };
  }, []);

  const run = useCallback(
    (only?: string[], fresh = false) =>
      latched(stopDrain, () => alive.current, async () => {
        const host = benchTargetHost(params.host, process.env.EXPO_PUBLIC_DOMAIN);
        if (host === null) {
          const shown = String(params.host ?? process.env.EXPO_PUBLIC_DOMAIN);
          diag({ k: "refused", t: performance.now(), host: shown });
          setRefused(shown);
          return;
        }
        setRefused(null);
        recorder.postTo(host);
        drain.current = setInterval(() => {
          probe.drain();
          probe.sampleSystem();
        }, 1000);
        const key = `${benchBuild().scriptURL}|${only?.join(",") ?? "all"}`;
        const progress = fresh ? freshProgress(key) : await loadProgress(key);
        const known = new Set(benchScenarios().map(([n]) => n));
        for (const n of (params.skip ?? "").split(",")) {
          if (known.has(n) && !progress.done.includes(n)) {
            progress.done.push(n);
            progress.results[n] = "done in an earlier run";
          }
        }
        if (progress.finished) {
          setResults(progress.results);
          diag({ k: "resume", t: performance.now(), done: progress.done, next: null });
          diag({ k: "run", t: performance.now(), phase: "end", names: [] });
          return;
        }
        let capturing = false;
        let attempted = false;
        const setCapture = async (want: boolean) => {
          if (!want) {
            capturing = false;
            if (!attempted) return;
            attempted = false;
            await probe.stopCapture().catch(captureFailed("stop"));
            return;
          }
          if (capturing || params.capture === "0" || !probe.canCapture()) return;
          attempted = true;
          let timer: ReturnType<typeof setTimeout> | undefined;
          const silent = new Promise<boolean>((r) => {
            timer = setTimeout(() => r(captureFailed("start")(new Error(`no answer in 5 s`))), 5000);
          });
          const started = probe.startCapture(true).catch(captureFailed("start"));
          capturing = await Promise.race([started, silent]);
          clearTimeout(timer);
          if (!capturing) void started.then((late) => late && probe.stopCapture().catch(captureFailed("stop")));
        };
        diag({ k: "build", t: performance.now(), ...benchBuild() });
        let said: string | null = null;
        const ctx: BenchContext = {
          params,
          showTable: (state, points, dealt = false) =>
            new Promise((resolve) => {
              shown.current = resolve;
              const show = () => setTable({ state, points });
              if (dealt) startTransition(show);
              else show();
            }),
          showProof: (proof) =>
            new Promise((resolve) => {
              shown.current = resolve;
              setTable({ state: null, proof: proof ?? undefined });
            }),
          showPace: setPace,
          report: (text) => {
            said = text;
          },
          sleep: (ms) => new Promise((r) => setTimeout(r, ms)),
          awaitForeground: async () => {
            if (!interrupted.current) return false;
            await foreground(alive);
            interrupted.current = false;
            return alive.current;
          },
          frames: (on, until) => {
            recordFrames(on, until);
            stopJs.current?.();
            stopJs.current = on ? startJsLag() : null;
          },
          armFrames,
          gallery: GALLERY,
          showNotice: (shot) => showNotice.current(shot),
        };
        const queued = benchScenarios().filter(([name]) => !only || only.includes(name));
        const names = queued.map(([name]) => name);
        diag({ k: "run", t: performance.now(), phase: "start", names });
        setResults(progress.results);
        diag({ k: "resume", t: performance.now(), done: progress.done, next: names.find((n) => !progress.done.includes(n)) ?? null });
        const cuts: Record<string, number> = {};
        const finish = (name: string, error: string | null) => {
          progress.done.push(name);
          progress.results[name] = error ?? said ?? "done";
          said = null;
          setResults({ ...progress.results });
          return saveProgress(progress);
        };
        for (const [name, scenario] of queued) {
          // A start is counted before the scenario runs, so a kill mid-scenario still counts against it.
          while (alive.current && !progress.done.includes(name)) {
            progress.starts[name] = (progress.starts[name] ?? 0) + 1;
            await saveProgress(progress);
            if (progress.starts[name] > MAX_STARTS) {
              diag({ k: "scenario", t: performance.now(), name, phase: "start" });
              const error = `abandoned: started ${MAX_STARTS} times without finishing`;
              diag({ k: "scenario", t: performance.now(), name, phase: "end", error });
              await finish(name, error);
              break;
            }
            diag({ k: "scenario", t: performance.now(), name, phase: "start" });
            diag({ k: "latency", t: performance.now(), outputMs: probe.outputLatencyMs(), ioMs: probe.ioBufferMs(), inputMs: probe.inputLatencyMs() });
            await setCapture(needsCapture(name));
            interrupted.current = away();
            const error = await scenario(ctx).then(() => null, (e: unknown) => String(e));
            const cut = interrupted.current || !alive.current;
            diag({ k: "scenario", t: performance.now(), name, phase: "end", error: cut ? `interrupted: ${error ?? "left the screen"}` : error });
            if (!cut) await finish(name, error);
            else {
              capturing = false;
              if ((cuts[name] = (cuts[name] ?? 0) + 1) <= MAX_STARTS) progress.starts[name] -= 1;
              await saveProgress(progress);
              await foreground(alive);
            }
          }
        }
        if (!alive.current) {
          await setCapture(false);
          return;
        }
        progress.finished = true;
        await saveProgress(progress);
        stopDrain();
        probe.drain();
        await setCapture(false);
        diag({ k: "run", t: performance.now(), phase: "end", names });
      }),
    [params, stopDrain]
  );

  useEffect(() => {
    shown.current();
  }, [table]);
  useEffect(() => {
    if (!params.scenario || autoRan.current) return;
    autoRan.current = true;
    void run(params.scenario === "all" ? undefined : params.scenario.split(","));
  }, [params.scenario, run]);

  // Beside other results it would stand over them.
  const figures = Object.keys(results).length === 1 && results[TABLE_TEST]?.includes("|") ? results[TABLE_TEST] : null;
  const playTable = () => void run([TABLE_TEST], true);
  return (
    <>
      <FrameProbe />
      {table.state ? (
        <GameTable
          gameState={table.state}
          viewerSeat={0}
          {...(table.points && { placementPoints: table.points, matchScore: { scores: table.points, target: BENCH_TARGET }, onRoundLanded: nothing, roundResult: BENCH_RESULT })}
          onPlay={nothing}
          onPass={nothing}
          onExchangeGive={nothing}
          onQuit={quit}
        />
      ) : figures !== null ? (
        <Figures text={figures} onAgain={playTable} onShare={probe.canShare() ? () => void probe.shareReport() : undefined} />
      ) : (
        <ScrollView contentContainerStyle={styles.page}>
          <Pressable accessibilityRole="button" onPress={() => void run(undefined, true)} style={pressDim(styles.button)}>
            <Text style={styles.text}>{COPY.runAll}</Text>
          </Pressable>
          <Pressable accessibilityRole="button" onPress={playTable} style={pressDim(styles.button)}>
            <Text style={styles.text}>{COPY.table}</Text>
          </Pressable>
          {refused !== null ? (
            <Text accessibilityRole="alert" style={styles.text}>
              {COPY.refused(refused)}
            </Text>
          ) : null}
          <Text selectable style={styles.text}>
            {JSON.stringify(results, null, 2)}
          </Text>
        </ScrollView>
      )}
      {table.proof && <ProofStage {...table.proof} />}
      <GalleryStage bind={bindStage} />
      {pace && <ScreenPace />}
    </>
  );
}

const styles = StyleSheet.create({
  page: { padding: Spacing.lg, gap: Spacing.md, backgroundColor: Colors.bg },
  stage: { ...StyleSheet.absoluteFill, alignItems: "center", justifyContent: "center", zIndex: Layer.alert },
  button: { minWidth: TOUCH_TARGET_MIN, minHeight: TOUCH_TARGET_MIN, padding: Spacing.md, backgroundColor: Colors.control },
  text: { ...Type.bodyStrong, fontSize: FontSize.sm },
});
