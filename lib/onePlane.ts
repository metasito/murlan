import { Platform, type ViewStyle } from "react-native";
import { flatMatrix, type Op } from "@/lib/flatMatrix";

const IOS = Platform.OS === "ios";

/**
 * A tilt, drawn where `ops` would draw it. iOS sorts tilted siblings by depth and cuts each where another passes through it,
 * so there they all lie on one plane and are painted in order.
 */
export function onePlane(ops: Op[]): NonNullable<ViewStyle["transform"]> {
  "worklet";
  return IOS ? [{ matrix: flatMatrix(ops) }] : ops;
}
