// A focused form field rings its whole row in gold and the input draws no outline of its own; a
// failed sign-in lands in the one inline error, white on the danger scrim.
import { test, expect } from "./fixtures";
import { openApp, registerNewAccount, uniqueUsername } from "./helpers/navigation";
import { it } from "../../locales/it";
import { Colors } from "../../lib/tokens";

const rgb = (hex: string) => `rgb(${[1, 3, 5].map((at) => parseInt(hex.slice(at, at + 2), 16)).join(", ")})`;
const RING = rgb(Colors.focusRing);

test("focus rings the row, and a sign-in error is the danger-scrim banner", async ({ page, baseURL, browserErrors }) => {
  await openApp(page, baseURL!);
  await page.getByRole("button", { name: "Accedi", exact: true }).click();
  await page.waitForURL(/\/auth/);

  const input = page.getByRole("textbox", { name: "Nome utente" });
  await input.focus();
  const look = await input.evaluate((el) => {
    const row = el.parentElement!;
    return {
      inputOutline: getComputedStyle(el).outlineStyle,
      rowBorder: getComputedStyle(row).borderTopColor,
      rowRadius: parseFloat(getComputedStyle(row).borderTopLeftRadius),
    };
  });
  expect(look.inputOutline).toBe("none");
  expect(look.rowBorder).toBe(RING);
  expect(look.rowRadius).toBeGreaterThan(0);

  await input.fill("nobody-here-xyz");

  const password = page.getByRole("textbox", { name: "Password" });
  await password.focus();
  await page.keyboard.press("Tab");
  const eye = page.getByRole("button", { name: "Mostra password" });
  await expect(eye).toBeFocused();
  const eyeRing = await eye.evaluate((el) => {
    const cs = getComputedStyle(el);
    return { style: cs.outlineStyle, width: parseFloat(cs.outlineWidth), shadow: cs.boxShadow };
  });
  expect(eyeRing.style !== "none" && eyeRing.width > 0 || eyeRing.shadow !== "none").toBe(true);

  await eye.click();
  const rowAfterClick = await password.evaluate((el) => getComputedStyle(el.parentElement!).borderTopColor);
  expect(rowAfterClick).not.toBe(RING);

  await page.getByRole("textbox", { name: "Password" }).fill("wrong-password-1");
  await page.getByRole("button", { name: "Accedi", exact: true }).last().click();
  const banner = page.getByTestId("form-error");
  await expect(banner).toBeVisible();
  const bg = await banner.evaluate((el) => getComputedStyle(el).backgroundColor);
  expect(bg).toBe(rgb(Colors.danger).replace("rgb", "rgba").replace(")", ", 0.92)"));
  const box = await banner.boundingBox();
  expect(box!.width).toBeGreaterThan(200);

  // The refused sign-in is the one console error this test provokes; anything else still fails it.
  expect(browserErrors.entries).toHaveLength(1);
  expect(browserErrors.entries[0]).toContain("401");
  browserErrors.entries.length = 0;
});

test("the username being changed is ringed once, and a form's Cancel sits level with its Save", async ({ page, baseURL }) => {
  test.setTimeout(60_000);
  await openApp(page, baseURL!);
  await registerNewAccount(page, uniqueUsername("rename"));
  await page.goto(`${baseURL!}/profile`);
  const middle = async (name: string) => {
    const box = (await page.getByRole("button", { name, exact: true }).boundingBox())!;
    return box.y + box.height / 2;
  };
  const level = async (where: string) =>
    expect(Math.abs((await middle(it["common.cancel"])) - (await middle(it["common.save"]))), `${where}: Cancel is off its Save`).toBeLessThanOrEqual(1);

  await page.getByTestId("btn-rename").click();
  const field = page.getByTestId("input-rename");
  await expect(field).toBeFocused();
  const look = await field.evaluate((el) => ({ own: getComputedStyle(el).outlineStyle, row: getComputedStyle(el.parentElement!).borderTopColor }));
  expect(look).toEqual({ own: "none", row: RING });
  await level("rename");
  await page.getByRole("button", { name: it["common.cancel"], exact: true }).click();

  await page.getByRole("button", { name: it["profile.changePasswordAction"], exact: true }).click();
  await level("change password");
});
