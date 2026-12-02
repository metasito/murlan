// A focused form field rings its whole row in gold and the input draws no outline of its own; a
// failed sign-in lands in the one inline error, white on the danger scrim.
import { test, expect } from "./fixtures";
import { openApp } from "./helpers/navigation";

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
  expect(look.rowBorder).toBe("rgb(201, 168, 76)");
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
  expect(rowAfterClick).not.toBe("rgb(201, 168, 76)");

  await page.getByRole("textbox", { name: "Password" }).fill("wrong-password-1");
  await page.getByRole("button", { name: "Accedi", exact: true }).last().click();
  const banner = page.getByTestId("form-error");
  await expect(banner).toBeVisible();
  const bg = await banner.evaluate((el) => getComputedStyle(el).backgroundColor);
  expect(bg).toBe("rgba(198, 40, 40, 0.92)");
  const box = await banner.boundingBox();
  expect(box!.width).toBeGreaterThan(200);

  // The refused sign-in is the one console error this test provokes; anything else still fails it.
  expect(browserErrors.entries).toHaveLength(1);
  expect(browserErrors.entries[0]).toContain("401");
  browserErrors.entries.length = 0;
});
