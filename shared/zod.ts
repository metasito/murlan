// The slim zod the client ships: `zod/mini` has no per-schema methods, so the classic API's code
// stays out of the bundle. Mini registers no locale of its own; without this every message reads
// "Invalid input" where the server's classic zod says what was wrong.
import * as z from "zod/mini";
import en from "zod/v4/locales/en.js";

z.config(en());

export { z };
