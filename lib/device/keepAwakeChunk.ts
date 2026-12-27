/** Of its own because Jest runs no `import()`: a test stands in for the download here. */
export const keepAwakeChunk = () => import("./keepAwakeBrowser");
