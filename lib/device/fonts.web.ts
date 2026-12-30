/**
 * Web loads its faces through CSS, not `useFonts`.
 *
 * The native TTFs carry every glyph of the family, so requiring them here would
 * put them all in the web bundle. The browser gets the WOFF2 subsets in public/fonts instead, declared by the @font-face block in
 * public/index.html and fetched only when text is first painted in that face.
 *
 * Rebuild the subsets with `node scripts/fonts/build-fonts.mjs`;
 * tests/tooling/fontSubset.test.ts fails if a string grows a character they lack, or if
 * a weight loses its declaration.
 */
export const APP_FONTS = {};
