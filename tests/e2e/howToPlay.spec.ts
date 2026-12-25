// The tutorial offer and what beats what are the first things on How to play,
// both on screen without a tap or a scroll. react-test-renderer never runs
// flexbox, so only a browser can say whether the offer and the first rules
// section are both actually on screen — in either orientation.
//
// What the browser cannot say is whether the offer is one accessible node.
// react-native-web renders it as `div[role=button][aria-label]`, and an
// explicit aria-label means descendants never surface as separate stops —
// neither `getByText` nor an ARIA snapshot moves when a child is exposed.
// That half is pinned on the platforms it matters on, in
// tests/native/howToPlayEntry.test.tsx.
import { test, expect } from "./fixtures";
import { openApp } from "./helpers/navigation";

const VIEWPORTS = [
  { name: "portrait", width: 390, height: 844 },
  { name: "landscape", width: 844, height: 390 },
];

for (const vp of VIEWPORTS) {
  test(`how to play — the tutorial is offered beside readable rules in ${vp.name}`, async ({
    page,
    baseURL,
  }) => {
    await page.setViewportSize({ width: vp.width, height: vp.height });
    await openApp(page, baseURL!);
    await page.goto(`${baseURL}/rules`);

    const cta = page.getByRole("button", { name: "Inizia il tutorial, una smazzata guidata" });
    await expect(cta).toBeInViewport();


    const ctaBox = (await cta.boundingBox())!;
    expect(ctaBox.height).toBeGreaterThanOrEqual(44);
    await expect(page.getByTestId("rules-values")).toBeInViewport({ ratio: 1 });
  });
}
