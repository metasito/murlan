/** Of its own because Jest runs no `import()`: a test stands in for the download here. */
export const openingChunk = () => import("./OpeningFilm");
export const OPENING_ART = require("../assets/images/home/opening.webp") as number;
