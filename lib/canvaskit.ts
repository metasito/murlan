/** The `canvaskit-wasm` @shopify/react-native-skia pins (tests/ui-rules/feltSurface.test.ts). */
export const CANVASKIT_VERSION = "0.41.0";

/** Where the web felt fetches CanvasKit's wasm, on the app's own origin: `server/app.ts` mounts the installed package here. */
export const CANVASKIT_URL = `/canvaskit-wasm@${CANVASKIT_VERSION}/bin/full/`;
