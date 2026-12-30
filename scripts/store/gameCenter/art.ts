/**
 * The ten pictures Game Center shows for the achievements: `npm run store:achievements`. It writes images/ beside this.
 * Each is the app's own won medal (GoalMedal) on the icon's blue, all of it inside the circle Apple cuts.
 */
import { mkdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "@playwright/test";
import { build } from "esbuild";
import { ACHIEVEMENTS } from "../../../lib/achievements.ts";
import { PodiumMetal } from "../../../lib/tokens.ts";
import { GROUND } from "../designs.ts";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../..");
const OUT = path.join(ROOT, "scripts/store/gameCenter/images");
const SIDE = 1024;
const [lit, ground, corner] = GROUND.BLUE;

const drawer = await build({
  stdin: {
    contents: `import { createElement } from "react";
      import { renderToStaticMarkup } from "react-dom/server";
      import { GoalMedal } from "@/components/profile/GoalMedal";
      globalThis.medal = (id) => renderToStaticMarkup(createElement(GoalMedal, { id, won: true, size: ${SIDE} }));`,
    resolveDir: ROOT,
  },
  bundle: true,
  write: false,
  jsx: "automatic",
  // The CommonJS build: react-native-svg names native exports the web has not, which never run here.
  alias: { "react-native": "react-native-web/dist/cjs/index.js", "@react-native/assets-registry/registry": "react-native-web/dist/cjs/modules/AssetRegistry/index.js" },
  resolveExtensions: [".web.tsx", ".web.ts", ".web.js", ".tsx", ".ts", ".js"],
  define: { "process.env.NODE_ENV": '"production"', __DEV__: "false", global: "globalThis" },
  logLevel: "error",
});

mkdirSync(OUT, { recursive: true });
const browser = await chromium.launch();
try {
  const page = await browser.newPage({ viewport: { width: SIDE, height: SIDE } });
  await page.setContent(`<!doctype html><style>
    body { margin: 0; height: 100vh; background: radial-gradient(circle at 42% 34%, ${lit}, ${ground} 58%, ${corner} 118%); }
    svg { display: block; filter: drop-shadow(0 20px 22px rgba(0,0,12,.55)); }
  </style>`);
  await page.addScriptTag({ content: drawer.outputFiles[0].text });
  for (const { id } of ACHIEVEMENTS) {
    await page.evaluate(
      ({ id, ground, bigger }) => {
        document.body.innerHTML = (globalThis as unknown as { medal: (id: string) => string }).medal(id);
        const svg = document.querySelector("svg")!;
        const face = svg.querySelector<SVGLinearGradientElement>('[id$="face"]')!;
        const box = svg.querySelector<SVGPathElement>('[fill$="face)"]')!;
        const inSign = [...svg.querySelectorAll<SVGElement>(`[stroke="${ground}"], [fill="${ground}"]`)];
        const signs = [...svg.querySelectorAll<SVGGElement>("g[fill]")];
        if (signs.length !== 2) throw new Error(`GoalMedal drew ${signs.length} signs, not a cut and its lit edge`);
        // Apple shows these smaller than the app does.
        for (const sign of signs) sign.setAttribute("transform", `translate(32 32) scale(${bigger}) translate(-32 -32) ${sign.getAttribute("transform")}`);
        // What a sign leaves clear is one flat gold in the app, too small there to tell from the face behind it.
        inSign.forEach((part, i) => {
          const clear = face.cloneNode(true) as SVGLinearGradientElement;
          clear.id = `clear${i}`;
          const [{ x, y, width, height }, toFace] = [box.getBBox(), part.closest<SVGGElement>("g[fill]")!.getCTM()!.inverse().multiply(box.getCTM()!)];
          const { a, b, c, d, e, f } = toFace.translate(x, y).scaleNonUniform(width, height);
          clear.setAttribute("gradientUnits", "userSpaceOnUse");
          clear.setAttribute("gradientTransform", `matrix(${a} ${b} ${c} ${d} ${e} ${f})`);
          face.after(clear);
          for (const paint of ["stroke", "fill"]) if (part.getAttribute(paint) === ground) part.setAttribute(paint, `url(#clear${i})`);
        });
      },
      { id, ground: PodiumMetal.gold.mid, bigger: 1.2 }
    );
    // A JPEG has no transparency, which Apple refuses.
    await page.screenshot({ path: path.join(OUT, `${id}.jpg`), type: "jpeg", quality: 88 });
  }
} finally {
  await browser.close();
}
console.log(`the pictures are in ${path.relative(ROOT, OUT)}`);
