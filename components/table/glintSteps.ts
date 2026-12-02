/** The band's gradient fades out to nothing across its height; no mask view can shade the sprite along it, so its fade is `GLINT_STEPS` nested bands, each as tall as one step of the fade is wide. */
export const GLINT_STEPS = 3;

/** The opacity of nested band `k` (0 the tallest), over the ones outside it, that composes to a band `peak` strong at its middle and fading linearly to nothing at its edge. */
export function stepOpacity(peak: number, k: number): number {
  "worklet";
  const at = (n: number) => (peak * (n + 0.5)) / GLINT_STEPS;
  return k === 0 ? at(0) : 1 - (1 - at(k)) / (1 - at(k - 1));
}
