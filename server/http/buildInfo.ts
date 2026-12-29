import { execFileSync } from "node:child_process";

// Read on first ask, then held: a checkout only changes under a restarted
// process, so the first value is what is running — and importing this
// module (every test that loads the app) spawns no git and reads no env.
// Named only by the admin-only `/api/admin/version`, never by the public
// health body. The image has no `.git` to ask: its build sets COMMIT_SHA (Dockerfile).
let cached: string | undefined;

export function runningCommitSha(): string {
  if (cached !== undefined) return cached;
  if (process.env.COMMIT_SHA) return (cached = process.env.COMMIT_SHA);
  try {
    cached = execFileSync("git", ["rev-parse", "HEAD"], { cwd: process.cwd() }).toString().trim();
  } catch {
    cached = "unknown";
  }
  return cached;
}
