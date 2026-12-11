// Which instance a heartbeat came from, and whether it is still connected to the cluster.
import { test } from "node:test";
import assert from "node:assert/strict";
import { heartbeatPacket, RoutingPeers } from "../../server/socket/socketAdapter.ts";
import { instanceId } from "../../server/store/redis.ts";

const GRACE_MS = 10_000;
const beat = (instance: string) => ["murlan:adapter-heartbeat", instance];

test("this instance's heartbeat names it", () => {
  assert.deepEqual(heartbeatPacket(), beat(instanceId));
});

test("an instance whose heartbeat named it is heard for the grace, and not after", () => {
  const peers = new RoutingPeers();
  peers.heard("uid-a", beat("instance-a"), 0);
  assert.equal(peers.heardFrom("instance-a", GRACE_MS - 1), true);
  assert.equal(peers.heardFrom("instance-a", GRACE_MS), false);
  assert.equal(peers.heardFrom("instance-a", 0), false, "an expired name was kept");
});

test("no other emit names an instance", () => {
  const peers = new RoutingPeers();
  peers.heard("uid-b", ["murlan:table", "instance-b"], 0);
  peers.heard("uid-c", ["murlan:adapter-heartbeat"], 0);
  assert.equal(peers.heardFrom("instance-b", 1), false);
  assert.equal(peers.subscribed("instance-b", new Set(["uid-b"])), false);
});

test("an instance between subscriptions is not up while its uid is unsubscribed, and up again once it resubscribes, with no heartbeat between", async () => {
  const peers = new RoutingPeers();
  const subscribedAs = (...uids: string[]) => async () => new Set(uids);
  peers.heard("uid-a", beat("instance-a"), 0);
  peers.heard("uid-c", beat("instance-c"), 0);
  assert.equal(await peers.up("instance-a", 1, subscribedAs("uid-a", "uid-c")), true);
  assert.equal(await peers.up("instance-a", 2, subscribedAs("uid-c")), false);
  assert.equal(await peers.up("instance-a", 3, subscribedAs("uid-a", "uid-c")), true, "a resubscribed instance read as silent until its next heartbeat");
  assert.equal(peers.heardFrom("instance-c", 3), true);
  assert.equal(peers.heardFrom("instance-a", GRACE_MS), false, "a name outlived the grace");
});

test("an instance is up only while it is both heard within the grace and subscribed, and its subscriptions are read only once it is heard", async () => {
  const peers = new RoutingPeers();
  let reads = 0;
  const subscribedAs = (...uids: string[]) => async () => {
    reads++;
    return new Set(uids);
  };
  peers.heard("uid-a", beat("instance-a"), 0);
  assert.equal(await peers.up("instance-a", 1, subscribedAs("uid-a")), true);
  assert.equal(await peers.up("instance-a", 1, subscribedAs()), false, "a heard instance between subscriptions read as up");
  peers.heard("uid-a", beat("instance-a"), 0);
  assert.equal(await peers.up("instance-a", GRACE_MS, subscribedAs("uid-a")), false, "an instance past the grace read as up on its subscription alone");
  assert.equal(reads, 2);
  const unreadable = async (): Promise<Set<string>> => {
    throw new Error("Redis is down");
  };
  assert.equal(await peers.up("instance-never-heard", 1, unreadable), false);
  peers.heard("uid-a", beat("instance-a"), 0);
  await assert.rejects(peers.up("instance-a", 1, unreadable), /Redis is down/);
});

test("which of several instances are up is one read of the subscriptions, and none while none is heard", async () => {
  const peers = new RoutingPeers();
  let reads = 0;
  const subscribed = async () => {
    reads++;
    return new Set(["uid-a", "uid-b"]);
  };
  for (const name of ["a", "b", "c"]) peers.heard(`uid-${name}`, beat(`instance-${name}`), 0);
  assert.deepEqual([...(await peers.upAmong(["instance-a", "instance-b", "instance-c", "instance-never-heard"], 1, subscribed))].sort(), ["instance-a", "instance-b"]);
  assert.equal(reads, 1);
  assert.deepEqual([...(await peers.upAmong(["instance-never-heard"], 1, subscribed))], []);
  assert.equal(reads, 1, "the subscriptions were read with no instance heard");
});

test("an instance that says it is leaving is forgotten at once", () => {
  const peers = new RoutingPeers();
  peers.heard("uid-a", beat("instance-a"), 0);
  peers.left(["murlan:adapter-leaving", "instance-a"]);
  assert.equal(peers.heardFrom("instance-a", 1), false);
});
