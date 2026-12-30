import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { PassThrough, Writable } from "node:stream";
import { answeringServer, artifactFor, benchUrl, errorLine, isAnisetteError, isServerDown, lanAddress, metroEnv, needsInstall, parseDevices, pickRun, readHidden, serverReady } from "../../scripts/dev/ios-device.mjs";

const DAY = 24 * 60 * 60 * 1000;

test("reinstalls only on a first run, a native change, or a certificate near its 7-day expiry", () => {
  const state = { fingerprint: "f1", installedAt: 0 };
  assert.equal(needsInstall(null, { fingerprint: "f1", now: 0 }), true);
  assert.equal(needsInstall(state, { fingerprint: "f1", now: 5 * DAY }), false);
  assert.equal(needsInstall(state, { fingerprint: "f2", now: DAY }), true);
  assert.equal(needsInstall(state, { fingerprint: "f1", now: 6 * DAY + 1 }), true);
});

test("the LAN address skips virtual adapters and public addresses", () => {
  const v4 = (address: string, internal = false) => ({ address, family: "IPv4", internal });
  assert.equal(
    lanAddress({
      "vEthernet (WSL)": [v4("172.20.0.1")],
      "Loopback Pseudo-Interface 1": [v4("127.0.0.1", true)],
      Ethernet: [v4("8.8.8.8")],
      "Wi-Fi": [{ address: "fe80::1", family: "IPv6", internal: false }, v4("192.168.1.23")],
    }),
    "192.168.1.23",
  );
  assert.equal(lanAddress({ "vEthernet (Default Switch)": [v4("172.30.0.1")] }), null);
});

test("the LAN address skips a VPN's tunnel, which the phone cannot reach", () => {
  const v4 = (address: string) => ({ address, family: "IPv4", internal: false });
  assert.equal(
    lanAddress({
      "vEthernet (WSL (Hyper-V firewall))": [v4("172.27.176.1")],
      NordLynx: [v4("10.5.0.2")],
      "Wi-Fi": [v4("192.168.100.88")],
      "OpenVPN Data Channel Offload for NordVPN": [v4("10.100.0.2")],
    }),
    "192.168.100.88",
  );
});

test("usbmuxd's device list yields each UDID, USB before Wi-Fi", () => {
  const device = (type: string, id: number, udid: string) =>
    `<dict><key>DeviceID</key><integer>${id}</integer><key>MessageType</key><string>Attached</string><key>Properties</key><dict><key>ConnectionType</key><string>${type}</string><key>DeviceID</key><integer>${id}</integer><key>LocationID</key><integer>0</integer><key>SerialNumber</key><string>${udid}</string></dict></dict>`;
  const xml = `<plist><dict><key>DeviceList</key><array>${device("Network", 12, "WIFI")}${device("USB", 397, "CABLE")}</array></dict></plist>`;
  assert.deepEqual(
    parseDevices(xml).map((d: { udid: string; id: string }) => [d.udid, d.id]),
    [["CABLE", "397"], ["WIFI", "12"]],
  );
  assert.deepEqual(parseDevices("<plist><dict><key>DeviceList</key><array/></dict></plist>"), []);
});

test("only plumesign's closing Error: line counts as the failure", () => {
  const log = "[INFO plumesign::commands::account] Restoring session for a@b.c...\nError: Other error: Device ID 397 not found\n";
  assert.equal(errorLine(log), "Error: Other error: Device ID 397 not found");
  assert.equal(errorLine("[INFO] Restoring session for a@b.c...\n"), "");
});

test("a running build is waited for; otherwise the newest green one is used", () => {
  const run = (databaseId: number, status: string, conclusion = "") => ({ databaseId, status, conclusion });
  assert.deepEqual(pickRun([run(3, "in_progress"), run(2, "completed", "success")]), { wait: 3 });
  assert.deepEqual(pickRun([run(2, "completed", "success"), run(1, "completed", "success")]), { use: 2 });
  assert.deepEqual(pickRun([run(3, "completed", "failure"), run(2, "completed", "success")]), { use: 2, newerFailed: 3 });
  assert.equal(pickRun([run(3, "completed", "failure")]), null);
  assert.equal(pickRun([]), null);
});

test("the password prompt never echoes what is typed, even while editing it", async () => {
  const input = Object.assign(new PassThrough(), { setRawMode: () => {} });
  let shown = "";
  const output = new Writable({ write: (chunk, _enc, done) => ((shown += chunk), done()) });
  const answer = readHidden(input, output, "Password: ");
  input.write("secrex\u007f");
  input.write("t\r");
  assert.equal(await answer, "secret");
  assert.equal(shown, "Password: \n");
});

test("--diagnostics turns the diagnostics build on for Metro, and only then", () => {
  const on = metroEnv({ PATH: "p" }, "192.168.1.5", true);
  assert.equal(on.EXPO_PUBLIC_DIAGNOSTICS, "1");
  assert.equal(on.EXPO_PUBLIC_DOMAIN, "http://192.168.1.5:5000");
  assert.equal(on.REACT_NATIVE_PACKAGER_HOSTNAME, "192.168.1.5");
  assert.equal(metroEnv({ PATH: "p" }, "192.168.1.5", false).EXPO_PUBLIC_DIAGNOSTICS, undefined);
});

test("--bench fetches the Release bench build, never the dev client", () => {
  assert.deepEqual(artifactFor(true), { workflow: "ios-bench.yml", name: "murlan-ios-bench", ipa: "murlan-bench.ipa" });
  assert.deepEqual(artifactFor(false), { workflow: "ios-device.yml", name: "murlan-ios-dev", ipa: "murlan-dev.ipa" });
  assert.equal(benchUrl("192.168.1.5"), "murlan://bench?host=192.168.1.5&scenario=all");
});

test("the device server is api-only: no web export on the iPhone path", () => {
  const src = readFileSync(path.join(import.meta.dirname, "..", "..", "scripts", "dev", "ios-device.mjs"), "utf8");
  assert.match(src, /"e2e-server\.mjs"\), "--play", "--api-only"\]/);
  assert.doesNotMatch(src, /E2E_SKIP_BUILD/);
});

test("server readiness needs db and redis connected, not just an open port", async () => {
  const fake = (body: object, ok = true) => (async () => ({ ok, json: async () => body })) as unknown as typeof fetch;
  assert.equal(await serverReady(fake({ db: "connected", redis: "connected" })), true);
  assert.equal(await serverReady(fake({ db: "connected", redis: "down" })), false);
  assert.equal(await serverReady(fake({}, false)), false);
  assert.equal(await serverReady((async () => { throw new Error("refused"); }) as unknown as typeof fetch), false);
});

test("anisette failures are recognised for server rotation", () => {
  for (const e of ["Error: Anisette error: Provisioning socket error HTTP error: 502 Bad Gateway", "Error: HTTP request error 503 attempting to connect to https://gsa.apple.com/grandslam/GsService2", "Error: Plist error: Serde(\"invalid type: string \\\"<html>\\\"\")", "unknown variant `Busy`"]) assert.equal(isAnisetteError(e), true, e);
  assert.equal(isAnisetteError("Error: Device ID 86 not found"), false);
});

test("a slow signing server keeps the sign-in; an identity Apple refuses asks for another server", () => {
  const slow = [
    "Error: Anisette error: Invalid argument anisette request failed; error sending request for url (https://a/v3/get_headers): tcp connect error: deadline has elapsed",
    "Error: Anisette error: Invalid argument anisette server returned HTTP 502 Bad Gateway; please try again later",
    "Error: Anisette error: Invalid argument anisette server connection timed out after 10s: wss://a/v3/provisioning_session",
  ];
  for (const e of slow) assert.equal(isServerDown(e), true, e);
  const refused = "Error: Authentication SRP error -29004: This action could not be completed due to possible environment mismatch.";
  assert.equal(isAnisetteError(refused), true);
  assert.equal(isServerDown(refused), false);
  assert.equal(isServerDown("Error: Developer API error 1100 (HTTP Some(200)): Your session has expired. Please log in."), false);
});

test("the next signing server is the first that answers and was not tried", async () => {
  const up = (...names: string[]) => (async (url: string) => {
    if (!names.some((name) => url.startsWith(`${name}/`))) throw new Error("timed out");
    return { ok: true };
  }) as unknown as typeof fetch;
  assert.equal(await answeringServer(["a", "b", "c"], [], up("b", "c")), "b");
  assert.equal(await answeringServer(["a", "b", "c"], ["b"], up("b", "c")), "c");
  assert.equal(await answeringServer(["a", "b", "c"], ["c"], up("c")), null);
});
