// SessionStart hook for cloud containers: no process started by the environment's setup script
// survives it, so the Docker daemon is started per session.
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

if (process.env.CLAUDE_CODE_REMOTE === "true" && found("which", ["dockerd"]) && !found("pgrep", ["-x", "dockerd"])) {
  const log = openSync("/var/log/dockerd.log", "a");
  spawn("dockerd", [], { detached: true, stdio: ["ignore", log, log] }).unref();
}
