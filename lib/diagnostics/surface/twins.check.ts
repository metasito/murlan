// The web twins held to their native modules' types, as lib/device/twins.check.ts holds the rest: apart from them, because nothing
// outside this folder's own may import diagnostics (tests/tooling/diagnosticsGate.test.ts).
import type * as Pace from "./Pace";
import * as PaceWeb from "./Pace.web";
import type * as Surface from "./Surface";
import * as SurfaceWeb from "./Surface.web";

export const twins: [typeof Surface, typeof Pace] = [SurfaceWeb, PaceWeb];
