// The slim zod the client ships: `zod/mini` has no per-schema methods, so the classic API's code
// stays out of the bundle. Mini registers no locale of its own; without this every message reads
// "Invalid input" where the server's classic zod says what was wrong.
import * as z from "./zodUsed.ts";
import en from "zod/v4/locales/en.cjs";

// The locale is imported as CommonJS because Jest cannot require its ES module file; Node's ESM
// loader hands a CommonJS default over as the whole `exports`, Metro and Jest as the function.
const english = (en as unknown as { default?: typeof en }).default ?? en;

z.config(english());

export { z };
