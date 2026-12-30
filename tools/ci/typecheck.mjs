/** `npm run typecheck`: TypeScript 7, wherever Node finds it, since a worktree has no node_modules of its own. */
import { createRequire } from "node:module";
import path from "node:path";
import { relay } from "../../scripts/lib/proc.mjs";

const typescript = path.dirname(createRequire(import.meta.url).resolve("typescript7/package.json"));
relay(process.execPath, [path.join(typescript, "bin", "tsc"), "--noEmit"]);
