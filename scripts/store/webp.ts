import type { Page } from "@playwright/test";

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

export const webpOf = (tab: Page, picture: Buffer, type: "png" | "jpeg" | "webp", w: number) => redrawn(tab, picture, type, w, "webp");
