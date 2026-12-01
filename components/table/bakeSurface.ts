import { Skia, type SkSurface } from "@shopify/react-native-skia";

/** A GPU surface to bake on, `width` × `height` device pixels; `null` where none can be made. */
export const bakeSurface = (width: number, height: number): SkSurface | null => Skia.Surface.MakeOffscreen(width, height);
