// tests/server/serviceWorker.test.ts — /sw.js as the server sends it, run against a network and a
// storage held here: which requests it answers, and which build a player is given. That a browser
// opens the game with no network is tests/e2e/offlineOpens.spec.ts's.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { servedWebBuild } from "../helpers/served.ts";

const ORIGIN = "https://cards.example.test";
const SOURCE = readFileSync(path.resolve(import.meta.dirname, "..", "..", "public", "sw.js"));
const hash = (digit: string) => digit.repeat(32);
const ENTRY = `/_expo/static/js/web/entry-${hash("a")}.js`;
const TABLE = `/_expo/static/js/web/tableFile-${hash("b")}.js`;
const FACE = `/assets/images/cards/faces/ace_of_spades.${hash("c")}.webp`;
const PICTURE = `/assets/images/home/room.${hash("d")}.webp`;
const SOUND = `/assets/music/menu.${hash("e")}.webm`;
const SHELL = `<div id="root"></div><script src="${ENTRY}"></script>`;

let site: Awaited<ReturnType<typeof servedWebBuild>>;
let script = "";

before(async () => {
  site = await servedWebBuild({
    "dist/index.html": SHELL,
    "dist/sw.js": SOURCE,
    "dist/word.webp": "word",
    ...Object.fromEntries([ENTRY, TABLE, FACE, PICTURE, SOUND].map((file) => [`dist${file}`, file])),
  });
  script = (await site.request("/sw.js")).body.toString();
});
after(() => site.close());

type Answer = (path: string) => Response | Promise<Response>;
type Store = Map<string, Map<string, Response>>;
interface Asked {
  path: string;
  mode?: string;
  method?: string;
  headers?: Record<string, string>;
  origin?: string;
}

const online: Answer = (at) => new Response(at === "/" ? SHELL : `network ${at}`);
const offline: Answer = () => Promise.reject(new TypeError("no network"));

function worker({ code = script, stores = new Map() as Store, full = false, saveData = false } = {}) {
  const net = { answer: online, unregistered: false, skipped: false, claimed: false };
  const listeners = new Map<string, (event: object) => void>();
  const at = (request: string | { url: string }) => new URL(typeof request === "string" ? request : request.url, ORIGIN).pathname;
  const fetch = async (request: string | { url: string }) => net.answer(at(request));
  const open = async (name: string) => {
    const kept = stores.get(name) ?? new Map<string, Response>();
    stores.set(name, kept);
    const put = async (request: string, response: Response) => {
      if (full) throw new DOMException("full", "QuotaExceededError");
      kept.set(at(request), response);
    };
    return {
      put,
      match: async (request: string) => kept.get(at(request))?.clone(),
      keys: async () => [...kept.keys()].map((key) => ({ url: ORIGIN + key })),
      addAll: async (paths: string[]) => {
        for (const each of paths) await put(each, await fetch(each));
      },
    };
  };
  const self = {
    location: { origin: ORIGIN },
    addEventListener: (type: string, listener: (event: object) => void) => void listeners.set(type, listener),
    skipWaiting: async () => void (net.skipped = true),
    clients: { claim: async () => void (net.claimed = true) },
    registration: { unregister: async () => (net.unregistered = true) },
  };
  const caches = { open, keys: async () => [...stores.keys()], delete: async (name: string) => stores.delete(name) };
  vm.runInNewContext(code, { self, caches, fetch, URL, navigator: { connection: { saveData } }, setTimeout: (run: () => void) => setImmediate(run) });

  const happens = async (type: string, data?: string[]) => {
    const waits: Promise<unknown>[] = [];
    listeners.get(type)!({ data, waitUntil: (wait: Promise<unknown>) => waits.push(wait) });
    await Promise.all(waits);
  };
  /** What the page gets, or null where the worker leaves the request alone. */
  const ask = async ({ path: to, mode = "cors", method = "GET", headers = {}, origin = ORIGIN }: Asked) => {
    let answer: Promise<Response> | null = null;
    const waits: Promise<unknown>[] = [];
    listeners.get("fetch")!({
      request: { url: origin + to, mode, method, headers: new Headers(headers) },
      respondWith: (given: Promise<Response>) => (answer = given),
      waitUntil: (wait: Promise<unknown>) => waits.push(wait),
    });
    const text = answer && (await (await (answer as Promise<Response>)).text());
    await Promise.all(waits);
    return text;
  };
  const deploy = async () => {
    await happens("install");
    await happens("activate");
  };
  return { net, stores, happens, ask, deploy };
}

test("the worker is asked for again each time, and is let run", async () => {
  const res = await site.request("/sw.js");
  assert.equal(res.headers["cache-control"], "no-cache");
  assert.match(String(res.headers["content-type"]), /javascript/);
});

test("what is not the game's own page or a file of its build goes to the server untouched", async () => {
  const w = worker();
  await w.deploy();
  const left: Asked[] = [
    ...["/api/auth/me", "/socket.io/?EIO=4", "/health", "/sw.js", "/manifest.webmanifest"].map((to) => ({ path: to })),
    ...["/admin", "/privacy", "/terms", "/health/ready", "/api/account/export", "/no-such-screen"].map((to) => ({ path: to, mode: "navigate" })),
    { path: ENTRY, method: "POST" },
    { path: SOUND, headers: { range: "bytes=0-1" } },
    { path: ENTRY, origin: "https://elsewhere.example.test" },
  ];
  for (const asked of left) assert.equal(await w.ask(asked), null, asked.path);
});

test("a page is the server's while it answers, and the kept one when it is gone, failing or too slow", async () => {
  const w = worker();
  await w.deploy();
  w.net.answer = () => new Response("the next build's page");
  assert.equal(await w.ask({ path: "/lobby", mode: "navigate" }), "the next build's page");
  w.net.answer = () => new Response("a crash page", { status: 502 });
  assert.equal(await w.ask({ path: "/", mode: "navigate" }), SHELL);
  w.net.answer = offline;
  assert.equal(await w.ask({ path: "/lobby", mode: "navigate" }), SHELL);
  w.net.answer = () => new Promise((late) => setImmediate(() => setImmediate(() => late(new Response("late")))));
  assert.equal(await w.ask({ path: "/", mode: "navigate" }), SHELL);
});

test("a table against bots is kept before it is asked for, but not on a line that saves data", async () => {
  for (const saveData of [false, true]) {
    const w = worker({ saveData });
    await w.deploy();
    w.net.answer = offline;
    assert.equal(await w.ask({ path: ENTRY }), `network ${ENTRY}`);
    assert.equal(await w.ask({ path: "/word.webp" }), "network /word.webp");
    for (const file of [TABLE, FACE]) {
      if (saveData) await assert.rejects(w.ask({ path: file }), /no network/);
      else assert.equal(await w.ask({ path: file }), `network ${file}`);
    }
  }
});

test("a file is kept once it is used, and one the server no longer has is not", async () => {
  const w = worker();
  await w.deploy();
  await w.ask({ path: PICTURE });
  w.net.answer = () => new Response("the app's page in its place", { status: 404 });
  await w.ask({ path: SOUND });
  w.net.answer = offline;
  assert.equal(await w.ask({ path: PICTURE }), `network ${PICTURE}`);
  await assert.rejects(w.ask({ path: SOUND }), /no network/);
});

test("the files a page fetched before it had a worker are kept, and nothing else it names", async () => {
  const w = worker();
  await w.deploy();
  await w.happens("message", [PICTURE, "/api/auth/me"]);
  const kept = [...w.stores.values()].flatMap((store) => [...store.keys()]);
  assert.ok(kept.includes(PICTURE));
  assert.ok(!kept.includes("/api/auth/me"));
});

test("a new build keeps the pictures it still uses, drops the build before it, and touches nobody else's storage", async () => {
  const gone = `/assets/old.${hash("9")}.webp`;
  const stores: Store = new Map([
    ["murlan-before", new Map([["/", new Response("old page")], [PICTURE, new Response("carried")], [gone, new Response("old")]])],
    ["another-app", new Map([[SOUND, new Response("another app's")]])],
  ]);
  const w = worker({ stores });
  await w.happens("install");
  assert.equal(w.net.skipped, false, "taking over an open tab would delete the files it still asks for");
  assert.ok(stores.has("murlan-before"), "a tab on the old build still plays from its own files");
  await w.happens("activate");
  assert.equal(w.net.claimed, true);
  assert.deepEqual([...stores.keys()].filter((name) => !/^murlan-[0-9a-f]{16}$/.test(name)), ["another-app"]);
  w.net.answer = offline;
  assert.equal(await w.ask({ path: PICTURE }), "carried");
  assert.equal(await w.ask({ path: "/", mode: "navigate" }), SHELL);
  assert.equal(await w.ask({ path: gone }), null);
  await assert.rejects(w.ask({ path: SOUND }), /no network/);
});

test("deploys under one open tab leave its build and the newest, and a failed one takes nothing away", async () => {
  const stores: Store = new Map(["murlan-open", "another-app", "murlan-waited", "murlan-waited-too"].map((name) => [name, new Map()]));
  const w = worker({ stores });
  w.net.answer = (at) => (at === "/" ? new Response("down", { status: 502 }) : online(at));
  await assert.rejects(w.happens("install"));
  assert.ok(stores.has("murlan-waited-too"), "that build may still come into use");
  w.net.answer = online;
  await w.happens("install");
  assert.deepEqual([...stores.keys()].filter((name) => !/^murlan-[0-9a-f]{16}$/.test(name)), ["murlan-open", "another-app"]);
  assert.equal(stores.size, 3);
});

test("another build's page is never kept with this build's files", async () => {
  const w = worker();
  w.net.answer = (at) => new Response(at === "/" ? `<script src="/_expo/static/js/web/entry-${hash("f")}.js">` : at);
  await assert.rejects(w.happens("install"), /another build/);
});

test("full storage costs a player nothing but the offline game", async () => {
  const w = worker({ full: true });
  await assert.rejects(w.happens("install"));
  assert.equal(await w.ask({ path: PICTURE }), `network ${PICTURE}`);
  assert.equal(await w.ask({ path: "/", mode: "navigate" }), SHELL);
});

test("a font the page names by its content is kept like a script, and its fixed name is not fetched beside it", async (t) => {
  const font = `/fonts/Face_Text.${hash("f")}.woff2`;
  const page = `${SHELL}<style>src: url("${font}")</style>`;
  const built = await servedWebBuild({
    "dist/index.html": page,
    "dist/sw.js": SOURCE,
    [`dist${font}`]: "font",
    "dist/fonts/Face_Text.woff2": "font",
    [`dist${ENTRY}`]: ENTRY,
  });
  t.after(() => built.close());
  assert.equal((await built.request(font)).headers["cache-control"], "public, max-age=31536000, immutable");
  const w = worker({ code: (await built.request("/sw.js")).body.toString() });
  w.net.answer = (at) => new Response(at === "/" ? page : at);
  await w.happens("install");
  const kept = [...[...w.stores.values()][0]!.keys()];
  assert.ok(kept.includes(font), kept.join());
  assert.ok(!kept.includes("/fonts/Face_Text.woff2"), kept.join());
});

test("WEB_SERVICE_WORKER=off empties an installed worker's storage and removes it", async () => {
  process.env.WEB_SERVICE_WORKER = "off";
  const off = await servedWebBuild({ "dist/index.html": SHELL, "dist/sw.js": SOURCE });
  delete process.env.WEB_SERVICE_WORKER;
  const res = await off.request("/sw.js");
  await off.close();
  assert.equal(res.headers["cache-control"], "no-cache");
  const stores: Store = new Map([["murlan-before", new Map()], ["another-app", new Map()]]);
  const w = worker({ code: res.body.toString(), stores });
  await w.deploy();
  assert.deepEqual([...stores.keys()], ["another-app"]);
  assert.equal(w.net.unregistered, true);
});

/** The worker's push handlers against the windows it is given, and what it did with them. */
function notifying(windows: string[] = [], steerable = true) {
  const did: unknown[][] = [];
  const listeners = new Map<string, (event: object) => void>();
  // A tap allows one window to be brought forward: after a focus, the browser refuses openWindow.
  let spent = false;
  const self = {
    location: { origin: ORIGIN },
    addEventListener: (type: string, listener: (event: object) => void) => void listeners.set(type, listener),
    registration: { showNotification: async (title: string, options: object) => void did.push(["show", title, options]) },
    clients: {
      openWindow: async (url: string) => {
        if (spent) throw new Error("InvalidAccessError: Not allowed to open a window");
        did.push(["open", url]);
      },
      matchAll: async () =>
        windows.map((at) => {
          const window = {
            url: ORIGIN + at,
            focus: async () => {
              spent = true;
              did.push(["focus", at]);
            },
            navigate: async (url: string) => {
              if (!steerable) throw new TypeError("not controlled");
              did.push(["navigate", url]);
              return window;
            },
          };
          return window;
        }),
    },
  };
  vm.runInNewContext(script, { self, URL });
  const happens = async (type: string, event: object) => {
    const waits: Promise<unknown>[] = [];
    listeners.get(type)!({ ...event, waitUntil: (wait: Promise<unknown>) => waits.push(wait) });
    await Promise.all(waits);
    return did;
  };
  const click = (url?: string) => happens("notificationclick", { notification: { data: { url }, close: () => {} } });
  return { happens, click };
}

test("every push shows a notification, whatever it carried", async () => {
  const sent = { title: "Murlan Royale", body: "Ana invited you to play.", tag: "ABC234", url: "/join/ABC234" };
  const unreadable = { json: () => JSON.parse("{") };
  for (const [data, title] of [[{ json: () => sent }, sent.title], [unreadable, "Murlan Royale"], [null, "Murlan Royale"]] as const) {
    const [shown] = await notifying().happens("push", { data });
    assert.deepEqual(shown!.slice(0, 2), ["show", title]);
    // A repeat invite to the same room alerts again; renotify without a tag is a TypeError in a browser.
    const { tag, renotify } = shown![2] as { tag?: string; renotify: boolean };
    assert.equal(renotify, !!tag);
  }
});

test("a tapped invite goes to the game's open window, else to a new one, and never off the site", async () => {
  const invite = `${ORIGIN}/join/ABC234`;
  assert.deepEqual(await notifying().click("/join/ABC234"), [["open", invite]]);
  assert.deepEqual(await notifying(["/lobby"], false).click("/join/ABC234"), [["open", invite]]);
  assert.deepEqual(await notifying(["/admin", "/lobby"]).click("/join/ABC234"), [["navigate", invite], ["focus", "/lobby"]]);
  assert.deepEqual(await notifying().click("https://elsewhere.example.test/x"), [["open", `${ORIGIN}/`]]);
});
