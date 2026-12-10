/** The `canvaskit-wasm` @shopify/react-native-skia pins (tests/ui-rules/feltWeave.test.ts). */
export const CANVASKIT_VERSION = "0.41.0";

/**
 * Where the web felt fetches CanvasKit's wasm: the app's own origin, which `server/app.ts` serves from
 * the installed package. The version in the path is what lets that mount cache it as immutable.
 */
export const CANVASKIT_URL = `/canvaskit-wasm@${CANVASKIT_VERSION}/bin/full/`;
