// The one way a test mints a fresh username: tests/integration/ and tests/e2e/ both read it, and
// tests/tooling/inlineUsernames.test.ts refuses an integration test building one from the clock.
import { usernameProblem } from "../../shared/username.ts";

let minted = 0;

/**
 * `prefix` plus a tail no other run mints, refused by no username rule. Names minted in one loop
 * share a millisecond: the count keeps a worker's apart, the random tail other workers'. The
 * username filter reads leetspeak, so about 3 random names in 100,000 spell a refused word.
 */
export function uniqueUsername(prefix: string): string {
  minted += 1;
  const tail = Math.floor(Math.random() * 36 ** 4).toString(36).padStart(4, "0");
  const name = `${prefix}${Date.now().toString(36).slice(-6)}${minted.toString(36)}${tail}`;
  const problem = usernameProblem(name);
  if (problem === "notAllowed") return uniqueUsername(prefix);
  if (problem) throw new Error(`uniqueUsername("${prefix}") minted "${name}", which is ${problem}`);
  return name;
}
