import { Readable } from "node:stream";
import { spec as Spec } from "node:test/reporters";

/** @typedef {{ type: string, data: any }} Event */

/** What a file did, held until one of its tests fails, then let through whole and in order. */
async function* redFiles(/** @type {AsyncIterable<Event>} */ source) {
  /** @type {Map<string, Event[] | "red">} */
  const files = new Map();
  for await (const event of source) {
    const file = event.data?.file;
    const held = file === undefined ? "red" : (files.get(file) ?? []);
    if (held === "red") yield event;
    else if (event.type === "test:fail") {
      files.set(file, "red");
      yield* held;
      yield event;
    } else {
      held.push(event);
      files.set(file, held);
    }
  }
}

/**
 * node's spec reporter over the files that failed: all each one printed and ran, then the recap
 * tools/loop/ciVerdict.ts reads test ids from. A green file prints nothing; what it skipped is
 * results-node-reporter.mjs's to record, and the closing counts still say how many.
 * @param {AsyncIterable<Event>} source
 */
export default async function* failures(source) {
  yield* Readable.from(redFiles(source)).pipe(new Spec());
}
