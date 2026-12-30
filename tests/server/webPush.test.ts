// The web push channel short of a push service: which addresses the server will POST to, what a
// subscription is sent, and which ones are forgotten. That a browser shows it is
// tests/server/serviceWorker.test.ts's; delivery to a real device is nobody's but a device's.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createECDH, randomBytes } from "node:crypto";
import { generateRequestDetails, generateVAPIDKeys, type sendNotification } from "web-push";
import { isPushEndpoint } from "../../shared/pushEndpoint.ts";
import { sendWebPushes, vapidKeys, webPushPublicKey, type WebPushTarget } from "../../server/socket/webPush.ts";
import type { PushMessage } from "../../server/socket/pushShape.ts";

const INVITE: PushMessage = { title: "Murlan Royale", code: "FRIEND_INVITE", params: { username: "Ana" }, data: { roomCode: "abc234" } };

function target(name: string, locale = "en"): WebPushTarget {
  const ecdh = createECDH("prime256v1");
  ecdh.generateKeys();
  return { endpoint: `https://fcm.googleapis.com/fcm/send/${name}`, p256dh: ecdh.getPublicKey("base64url"), auth: randomBytes(16).toString("base64url"), locale };
}

test("only a known push service's https address is taken", () => {
  for (const good of [
    "https://fcm.googleapis.com/fcm/send/abc",
    "https://updates.push.services.mozilla.com/wpush/v2/abc",
    "https://web.push.apple.com/QOabc",
    "https://wns2-par02p.notify.windows.com/w/?token=abc",
  ]) assert.equal(isPushEndpoint(good), true, good);
  for (const bad of [
    "http://fcm.googleapis.com/fcm/send/abc",
    "https://127.0.0.1/abc",
    "https://fcm.googleapis.com.example.test/abc",
    "https://evilpush.apple.com/abc",
    "https://fcm.googleapis.com:8443/abc",
    "https://user@fcm.googleapis.com/abc",
    "https://example.test/fcm.googleapis.com",
    "not an address",
  ]) assert.equal(isPushEndpoint(bad), false, bad);
});

test("the channel is off without both keys, and no browser is offered one once the worker is retired", () => {
  assert.equal(vapidKeys({}), null);
  assert.equal(vapidKeys({ VAPID_PUBLIC_KEY: "p" }), null);
  assert.equal(vapidKeys({ VAPID_PUBLIC_KEY: "p", VAPID_PRIVATE_KEY: "" }), null);
  const env = { VAPID_PUBLIC_KEY: "p", VAPID_PRIVATE_KEY: "k" };
  assert.equal(webPushPublicKey(env), "p");
  assert.equal(webPushPublicKey({ ...env, WEB_SERVICE_WORKER: "off" }), null);
  assert.match(vapidKeys(env)!.subject, /^mailto:/);
});

test("each browser is sent its own language, the room's page, an hour to live and the room as topic", async () => {
  const keys = { ...generateVAPIDKeys(), subject: "mailto:a@example.test" };
  const sent: { body: Record<string, string>; headers: Record<string, unknown> }[] = [];
  const send = (async (subscription, payload, options) => {
    // The library's own request, built and encrypted, short of the network.
    const { headers } = generateRequestDetails(subscription, String(payload), options);
    sent.push({ body: JSON.parse(String(payload)), headers });
    return { statusCode: 201, body: "", headers: {} };
  }) as typeof sendNotification;

  assert.deepEqual(await sendWebPushes([target("a", "it")], INVITE, keys, send), []);
  const [{ body, headers }] = sent as [(typeof sent)[number]];
  assert.deepEqual(body, { title: "Murlan Royale", body: "Ana ti ha invitato a giocare.", tag: "ABC234", url: "/join/ABC234" });
  assert.equal(headers.TTL, 3600);
  assert.equal(headers.Topic, "ABC234");
  assert.match(String(headers.Authorization), /^vapid /);
});

test("a subscription the service says is gone is answered for deletion, and no other failure is", async () => {
  const send = (async ({ endpoint }) => {
    const status = Number(endpoint.split("/").pop());
    if (status) throw Object.assign(new Error("Received unexpected response code"), { statusCode: status });
    throw new Error("Socket timeout");
  }) as typeof sendNotification;
  const targets = ["404", "410", "429", "500", "timeout"].map((name) => target(name));
  const dead = await sendWebPushes(targets, INVITE, { publicKey: "p", privateKey: "k", subject: "mailto:a@example.test" }, send);
  assert.deepEqual(dead.map((e) => e.split("/").pop()).sort(), ["404", "410"]);
});
