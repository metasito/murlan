import type { Page } from "@playwright/test";

type Format = "png" | "jpeg" | "webp";

/** A picture as WebP, `w` pixels wide or its own width if that is less. */
export const webpOf = (tab: Page, picture: Buffer, type: Format, w: number) => redrawn(tab, picture, type, w, "webp");

/** A square PNG as a .ico of `sizes`. Each is drawn again on a canvas, which gives it the alpha channel Firefox wants of a PNG in one. */
export const icoOf = async (tab: Page, picture: Buffer, sizes: readonly number[]) => ico(await Promise.all(sizes.map((w) => redrawn(tab, picture, "png", w, "png"))));

/** The .ico that holds these PNGs: a header, an entry of 16 bytes for each, then the files as they are. */
export function ico(pngs: readonly Buffer[]): Buffer {
  const head = Buffer.alloc(6 + 16 * pngs.length);
  head.writeUInt16LE(1, 2);
  head.writeUInt16LE(pngs.length, 4);
  let at = head.length;
  pngs.forEach((png, i) => {
    const entry = 6 + 16 * i;
    head.writeUInt8(png.readUInt32BE(16), entry);
    head.writeUInt8(png.readUInt32BE(20), entry + 1);
    head.writeUInt16LE(1, entry + 4);
    head.writeUInt16LE(32, entry + 6);
    head.writeUInt32LE(png.length, entry + 8);
    head.writeUInt32LE(at, entry + 12);
    at += png.length;
  });
  return Buffer.concat([head, ...pngs]);
}

/** A picture redrawn `w` pixels wide, or its own width if that is less. A PNG comes out with an alpha channel. */
export async function redrawn(tab: Page, picture: Buffer, type: "png" | "jpeg" | "webp", w: number, as: "webp" | "png"): Promise<Buffer> {
  const made = await tab.evaluate(async ([src, most, format]) => {
    const img = new Image();
    img.src = src;
    await img.decode();
    const canvas = document.createElement("canvas");
    canvas.width = Math.min(most, img.width);
    canvas.height = Math.round((canvas.width * img.height) / img.width);
    const paint = canvas.getContext("2d")!;
    paint.imageSmoothingQuality = "high";
    paint.drawImage(img, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL(`image/${format}`, 0.86).split(",")[1];
  }, [`data:image/${type};base64,${picture.toString("base64")}`, w, as] as const);
  return Buffer.from(made, "base64");
}
