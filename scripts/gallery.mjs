/**
 * The newest device gallery of a branch, downloaded and laid side by side: prints the sheets and the folder.
 *
 *   node scripts/gallery.mjs [branch]      the current branch by default
 *
 * A row is a screen or a table state, a column a device. Taken by `ios-gallery.yml`, and by `maestro.yml` with
 * `-f gallery=true` (docs/agents/device-runs.md § A gallery of every screen).
 */
import { mkdirSync, mkdtempSync, readdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { chromium } from "playwright";
import { gh, git, REPO } from "./lib/cli.mjs";
import { isInvokedDirectly } from "./lib/entry.mjs";

export const ARTIFACTS = ["gallery-ios-phone", "gallery-ios-small", "gallery-ios-pad", "gallery-ios-padmini", "gallery-vision", "gallery-android"];
const DEVICES = ["ios-phone", "android-phone", "ios-small", "android-small", "ios-pad", "ios-padmini", "vision"];
const ROWS_PER_SHEET = 4;

/** The pictures as rows of one name each, a cell null where that device has none. */
export function rowsOf(files) {
  const shots = files.flatMap((file) => {
    const device = DEVICES.find((d) => file.replace(/^missed-/, "").startsWith(`${d}-`));
    return device && file.endsWith(".png") ? [{ file, device, name: file.replace(/^missed-/, "").slice(device.length + 1, -4) }] : [];
  });
  return [...new Set(shots.map((s) => s.name))].map((name) => ({
    name,
    cells: DEVICES.map((device) => shots.find((s) => s.name === name && s.device === device)?.file ?? null),
  }));
}

const cell = (file, device) =>
  `<td>${device}${file?.startsWith("missed-") ? " <b>NOT REACHED, this is what was there</b>" : ""}<br>${file ? `<img src="${file}">` : "<b>no picture</b>"}</td>`;
const sheet = (rows) =>
  `<style>body{font:14px sans-serif;margin:8px;width:${DEVICES.length * 490}px}td{width:480px;vertical-align:top}img{width:480px}b{color:#c00}</style>${rows
    .map((r) => `<h3>${r.name}</h3><table><tr>${r.cells.map((file, i) => cell(file, DEVICES[i])).join("")}</tr></table>`)
    .join("")}`;

async function main(branch = git().text(["branch", "--show-current"])) {
  const shots = path.join(tmpdir(), "murlan-shots");
  mkdirSync(shots, { recursive: true });
  const out = mkdtempSync(path.join(shots, "gallery-"));
  for (const name of ARTIFACTS) {
    const { artifacts } = JSON.parse(gh(["api", `repos/${REPO}/actions/artifacts?name=${name}&per_page=100`]));
    const newest = artifacts
      .filter((a) => !a.expired && a.workflow_run.head_branch === branch)
      .sort((a, b) => b.created_at.localeCompare(a.created_at))[0];
    if (!newest) {
      console.log(`${name}: none on ${branch}`);
      continue;
    }
    gh(["run", "download", String(newest.workflow_run.id), "-n", name, "-D", out]);
    console.log(`${name}: run ${newest.workflow_run.id}, commit ${newest.workflow_run.head_sha.slice(0, 9)}, ${newest.created_at}`);
  }
  const rows = rowsOf(readdirSync(out).sort());
  if (rows.length === 0) return 1;
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({ viewport: { width: DEVICES.length * 490 + 16, height: 800 } });
    for (let i = 0; i < rows.length; i += ROWS_PER_SHEET) {
      const file = path.join(out, `sheet-${String(i / ROWS_PER_SHEET + 1).padStart(2, "0")}`);
      writeFileSync(`${file}.html`, sheet(rows.slice(i, i + ROWS_PER_SHEET)));
      await page.goto(pathToFileURL(`${file}.html`).href);
      await page.screenshot({ path: `${file}.png`, fullPage: true });
      console.log(`${file}.png`);
    }
  } finally {
    await browser.close();
  }
  console.log(`each picture at full size: ${out}`);
  return 0;
}

if (isInvokedDirectly(process.argv[1], import.meta.url)) process.exitCode = await main(process.argv[2]);
