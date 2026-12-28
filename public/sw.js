/* global BUILD, SCREENS */
// Served behind the two constants that describe this build (server/http/serviceWorker.ts). Why it
// keeps what it keeps: docs/adr/0030-a-service-worker-keeps-one-build.md.
const PREFIX = "murlan-";
const CACHE = PREFIX + BUILD.version;
const NAVIGATION_MS = 3000;
const files = new Set(BUILD.files);
const fixed = new Set(BUILD.fixed);

/** Storage may be full, or refused: then the network answers, as without a worker. */
const held = async (path) => {
  try {
    return await (await caches.open(CACHE)).match(path);
  } catch {
    return undefined;
  }
};

const hold = async (path, response) => {
  try {
    if (response.status === 200) await (await caches.open(CACHE)).put(path, response);
  } catch {}
};

/** One at a time: the page and its pictures need the line more. */
async function holdEach(paths) {
  for (const path of paths) {
    if (await held(path)) continue;
    const response = await fetch(path).catch(() => undefined);
    if (response) await hold(path, response);
  }
}

const builds = async () => (await caches.keys()).filter((name) => name.startsWith(PREFIX));

const drop = (names) => Promise.all(names.filter((name) => name !== CACHE).map((name) => caches.delete(name)));

async function carryOver() {
  for (const name of await builds()) {
    if (name === CACHE) continue;
    const old = await caches.open(name);
    for (const { url } of await old.keys()) {
      const path = new URL(url).pathname;
      if (files.has(path) && !(await held(path))) await hold(path, await old.match(url));
    }
  }
}

async function install() {
  const cache = await caches.open(CACHE);
  await carryOver();
  await cache.addAll([...BUILD.first, ...BUILD.fixed].filter((path) => path !== "/"));
  const shell = await fetch("/", { cache: "no-cache" });
  // During a deploy another instance may answer with another build's page, whose files are not these.
  const html = await shell.clone().text();
  if (!shell.ok || !BUILD.first.every((path) => html.includes(path))) throw new Error("the page is another build's");
  await cache.put("/", shell);
  if (!navigator.connection?.saveData) await holdEach(BUILD.play);
  // The oldest is the active worker's, since activating drops the rest: open tabs play from it. Those between waited and never will be used.
  await drop((await builds()).slice(1));
}

async function activate() {
  await drop(await builds());
  await self.clients.claim();
}

async function page(event) {
  // Never a navigation preload: the browser sends one for the addresses left alone too, and spends a link that works once.
  const online = fetch(event.request);
  event.waitUntil(online.catch(() => {}));
  const late = new Promise((resolve) => setTimeout(resolve, NAVIGATION_MS));
  const answer = await Promise.race([online, late]).catch(() => undefined);
  if (answer && answer.status < 500) return answer;
  return (await held("/")) ?? answer ?? online;
}

async function file(event, path) {
  const kept = await held(path);
  if (kept) return kept;
  const response = await fetch(event.request);
  event.waitUntil(hold(path, response.clone()));
  return response;
}

const orHeld = (event, path) =>
  fetch(event.request).catch(async (error) => {
    const kept = await held(path);
    if (kept) return kept;
    throw error;
  });

self.addEventListener("install", (event) => event.waitUntil(install()));
self.addEventListener("activate", (event) => event.waitUntil(activate()));
self.addEventListener("message", (event) => event.waitUntil(holdEach(event.data.filter((path) => files.has(path)))));
self.addEventListener("fetch", (event) => {
  const { request } = event;
  const { origin, pathname } = new URL(request.url);
  if (request.method !== "GET" || origin !== self.location.origin || request.headers.has("range")) return;
  if (request.mode === "navigate") {
    if (SCREENS.some((screen) => screen.test(pathname))) event.respondWith(page(event));
  } else if (files.has(pathname)) event.respondWith(file(event, pathname));
  else if (fixed.has(pathname)) event.respondWith(orHeld(event, pathname));
});
