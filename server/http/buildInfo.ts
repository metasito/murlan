import { execFileSync } from "node:child_process";

// Read on first ask, then held: a checkout only changes under a restarted
// process, so the first value is what is running — and importing this
// module (every test that loads the app) spawns no git and reads no env.
// Named only by the admin-only `/api/admin/version`, never by the public
// health body. An assembled artefact has no `.git` to ask and reports
// "unknown" — tag the image with the commit (docs/DEPLOY-RUNBOOK.md).
let cached: string | undefined;

export function runningCommitSha(): string {
  if (cached !== undefined) return cached;
  try {
    cached = execFileSync("git", ["rev-parse", "HEAD"], { cwd: process.cwd() }).toString().trim();
  } catch {
    cached = "unknown";
  }
  return cached;
}
