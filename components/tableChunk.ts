/**
 * Of its own because Jest runs no `import()`: a test stands in for the download here. All that draws a table is one
 * file: what two chunks share, Metro puts in a third that the page loads before home.
 */
export const tableChunk = () => import("./tableFile");
