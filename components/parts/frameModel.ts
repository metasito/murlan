// The enamel frame's own measures, in frame widths.
//
// JSX-free, runtime imports relative — docs/agents/checks.md, "Node's TypeScript loader".

/** Its height. */
export const FRAME_TALL = 1.4;
export const FRAME_CORNER = 0.092;
/** The metal's thickness, and the corner of the window it leaves. */
export const FRAME_WINDOW = { inset: 0.045, corner: 0.052 };
/** The pictures of its metal and of its shade, from the frame's top left corner, and how much of that shade is seen. */
export const FRAME_METAL = { x: -0.04, y: -0.04, w: 1.08, h: 1.48 };
export const FRAME_SHADE = { x: -0.212, y: -0.2268, w: 1.484, h: 1.9936 };
export const FRAME_SHADE_OPACITY = 0.8;
/** How far off the eye stands from one that turns about its upright. */
export const FRAME_PERSPECTIVE = 7;
