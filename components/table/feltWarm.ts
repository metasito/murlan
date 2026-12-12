let warm = false;

/** The warm-up has loaded CanvasKit and the Skia felt chunk: a table can mount the Skia felt with no fallback under it. */
export const markFeltWarm = () => void (warm = true);
export const isFeltWarm = () => warm;
export const resetFeltWarm = () => void (warm = false);
