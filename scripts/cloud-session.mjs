// SessionStart hook for cloud containers. The image's own Node precedes /usr/local/bin, where the
// environment's setup script puts the pinned one, and no process started by that script survives it.
import { execFileSync, spawn } from "node:child_process";
import { appendFileSync, openSync, readFileSync } from "node:fs";

const quiet = (command, args) => {
  try {
    return execFileSync(command, args, { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
  } catch {
    return null;
  }
};

if (process.env.CLAUDE_CODE_REMOTE === "true") {
  const pinned = readFileSync(new URL("../.node-version", import.meta.url), "utf8").trim();
  const envFile = process.env.CLAUDE_ENV_FILE;
  if (envFile && quiet("/usr/local/bin/node", ["--version"])?.startsWith(`v${pinned}.`)) {
    appendFileSync(envFile, "export PATH=/usr/local/bin:$PATH\n");
  }
  if (quiet("which", ["dockerd"]) && !quiet("pgrep", ["-x", "dockerd"])) {
    const log = openSync("/var/log/dockerd.log", "a");
    spawn("dockerd", [], { detached: true, stdio: ["ignore", log, log] }).unref();
  }
}
