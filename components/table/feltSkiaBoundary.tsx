import skiaViewApi from "@shopify/react-native-skia/lib/module/specs/NativeSkiaModule";
import { LoadSkiaWeb, WithSkiaWeb } from "@shopify/react-native-skia/lib/module/web";
import { CANVASKIT_URL } from "@/lib/canvaskit";
import { setCanvasKitStatus } from "./canvasKitState";
import type { FeltCanvasProps } from "./feltCanvas";

const loadFeltCanvas = () =>
  import("./skiaCanvases").then((m) => ({ default: (props: FeltCanvasProps) => <m.FeltCanvas {...props} Ends={m.EndB} /> }));
// Importing this module installs `global.SkiaViewApi`; tree shaking drops an import it sees no use of.
void skiaViewApi;
const opts = { locateFile: (file: string) => CANVASKIT_URL + file };

let loading: Promise<boolean> | undefined;
let retry: Promise<boolean> | undefined;

/** Whether CanvasKit loaded. A fetch that fails is an answer here, never an error thrown to a boundary: React logs every error one catches. */
export const canvasKitLoads = (): Promise<boolean> => (loading ??= LoadSkiaWeb(opts).then(
  () => (setCanvasKitStatus("loaded"), true),
  () => (setCanvasKitStatus("failed"), false)
));

/** A table mounting gives a failed load one more try, shared by every table mounting together; a second failure stays cached. */
export const canvasKitLoadsAtMount = async (): Promise<boolean> => {
  if ((await loading) === false) return (retry ??= ((loading = undefined), canvasKitLoads()));
  return canvasKitLoads();
};

export default function FeltSkiaBoundary(props: FeltCanvasProps) {
  return <WithSkiaWeb opts={opts} getComponent={loadFeltCanvas} componentProps={props} />;
}
