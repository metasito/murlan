// SessionStart hook for cloud containers: no process started by the environment's setup script
// survives it, so the Docker daemon is started per session. A fresh clone has no hooks path either.
import { execFileSync, spawn } from "node:child_process";
import { openSync, readFileSync } from "node:fs";

const found = (command, args) => {
  try {
    execFileSync(command, args, { stdio: "ignore" });
    return true;
  } catch {
    return false;
  }
};

const remote = process.env.CLAUDE_CODE_REMOTE === "true";

if (remote && !found("git", ["-C", import.meta.dirname, "config", "core.hooksPath", ".githooks"])) {
  console.log("cloud-session: core.hooksPath could not be set, so .githooks/pre-push does not run");
}

if (remote && found("which", ["dockerd"]) && !found("pgrep", ["-x", "dockerd"])) {
  const log = openSync("/var/log/dockerd.log", "a");
  spawn("dockerd", [], { detached: true, stdio: ["ignore", log, log] }).unref();
}

// The environment's snapshot is older than main: agent:check refuses a tree whose packages lag the lockfile.
// Only as a session starts: after a compaction, tests or agents may be running on these packages.
const starting = () => {
  try {
    return JSON.parse(readFileSync(0, "utf8")).source === "startup";
  } catch {
    return false;
  }
};
if (remote && !process.stdin.isTTY && starting()) {
  const root = new URL("..", import.meta.url).pathname;
  try {
    const { checkLockDrift } = await import("../tools/agent/worktrees.mjs");
    const behind = checkLockDrift(root).length;
    if (behind) {
      execFileSync("npm", ["install", "--no-save", "--no-audit", "--no-fund"], { cwd: root, stdio: "ignore", timeout: 5 * 60_000 });
      const left = checkLockDrift(root).length;
      console.log(left ? `cloud-session: ${left} packages still lag package-lock.json; run npm ci` : `cloud-session: updated ${behind} packages to package-lock.json`);
    }
  } catch (err) {
    console.log(`cloud-session: packages could not be checked against package-lock.json (${err.message.split("\n")[0]}); run npm ci if agent:check asks`);
  }
}
