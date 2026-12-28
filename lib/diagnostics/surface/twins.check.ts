// The web twin held to its native module's type, as lib/device/twins.check.ts holds the rest: apart from them, because nothing
// outside this folder's own may import diagnostics (tests/tooling/diagnosticsGate.test.ts).
import type * as Surface from "./Surface";
import * as SurfaceWeb from "./Surface.web";

export const twins: [typeof Surface] = [SurfaceWeb];
