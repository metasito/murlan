// SessionStart hook for cloud containers: no process started by the environment's setup script
// survives it, so the Docker daemon is started per session. A fresh clone has no hooks path either.
import { execFileSync, spawn } from "node:child_process";
import { openSync } from "node:fs";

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
