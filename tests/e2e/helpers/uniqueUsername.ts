// The one way a test mints a fresh username, light enough for the
// black-box load harness: tests/e2e/helpers/navigation.ts re-exports it
// for the specs. Registration writes to a database shared with every
// other suite and every earlier run, so a fixed name passes once and
// 409s forever after. Names minted in one loop share a millisecond: the
// count keeps a worker's apart, the random tail other workers'. The
// username filter reads leetspeak, so about 3 random names in 100,000
// spell a refused word; those are re-minted, never sent.
import { usernameProblem } from "../../../shared/username.ts";

let minted = 0;

export function uniqueUsername(prefix: string): string {
  minted += 1;
  const tail = Math.floor(Math.random() * 36 ** 4).toString(36).padStart(4, "0");
  const name = `${prefix}${Date.now().toString(36).slice(-6)}${minted.toString(36)}${tail}`;
  const problem = usernameProblem(name);
  if (problem === "notAllowed") return uniqueUsername(prefix);
  if (problem) throw new Error(`uniqueUsername("${prefix}") minted "${name}", which is ${problem}`);
  return name;
}
