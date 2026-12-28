// A focused form field rings its whole row in gold and the input draws no outline of its own; a
// failed sign-in marks both fields in the colour of danger and says why once, in the last of them.
import { test, expect } from "./fixtures";
import { openApp, registerNewAccount, uniqueUsername } from "./helpers/navigation";
import { it } from "../../locales/it";
import { Colors, Enamel } from "../../lib/tokens";

const rgb = (hex: string) => `rgb(${[1, 3, 5].map((at) => parseInt(hex.slice(at, at + 2), 16)).join(", ")})`;
const RING = rgb(Colors.focusRing);

test("focus rings the row, and a refused sign-in marks both fields in the colour of danger", async ({ page, baseURL, browserErrors }) => {
  await openApp(page, baseURL!);
  await page.getByRole("button", { name: "Accedi", exact: true }).click();
  await page.waitForURL(/\/auth/);

  const input = page.getByRole("textbox", { name: "Nome utente" });
  await input.focus();
  const look = await input.evaluate((el) => {
    const row = el.parentElement!;
    return {
      inputOutline: getComputedStyle(el).outlineStyle,
      rowRing: { color: getComputedStyle(row).outlineColor, style: getComputedStyle(row).outlineStyle },
      rowRadius: parseFloat(getComputedStyle(row).borderTopLeftRadius),
    };
  });
  expect(look.inputOutline).toBe("none");
  expect(look.rowRing).toEqual({ color: RING, style: "solid" });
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
  const rowAfterClick = await password.evaluate((el) => getComputedStyle(el.parentElement!).outlineStyle);
  expect(rowAfterClick).toBe("none");

  await page.getByRole("textbox", { name: "Password" }).fill("wrong-password-1");
  await page.getByRole("button", { name: "Accedi", exact: true }).last().click();
  const said = page.getByTestId("field-error");
  await expect(said).toHaveCount(1);
  await expect(said).toBeVisible();
  await expect(page.getByTestId("form-error")).toHaveCount(0);
  const [words, row] = [(await said.boundingBox())!, (await password.evaluateHandle((el) => el.parentElement!).then((el) => el.boundingBox()))!];
  expect([words.y >= row.y - 1, words.y + words.height <= row.y + row.height + 1, words.x + words.width <= row.x + row.width], "the reason is not whole in its field").toEqual([true, true, true]);
  for (const field of [input, password]) {
    const marks = await field.evaluate((el) => [...el.parentElement!.children].map((part) => getComputedStyle(part).boxShadow));
    expect(marks.join(), "a refused field is not marked in the colour of danger").toContain(rgb(Enamel.red.face));
  }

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
  // Until it holds: a dialog rises as it opens, and the two are read one after the other.
  const level = (where: string) =>
    expect.poll(async () => Math.abs((await middle(it["common.cancel"])) - (await middle(it["common.save"]))), { message: `${where}: Cancel is off its Save` }).toBeLessThanOrEqual(1);

  await page.getByTestId("btn-rename").click();
  const field = page.getByTestId("input-rename");
  await expect(field).toBeFocused();
  const look = await field.evaluate((el) => ({ own: getComputedStyle(el).outlineStyle, row: getComputedStyle(el.parentElement!).outlineColor, drawn: getComputedStyle(el.parentElement!).outlineStyle }));
  expect(look).toEqual({ own: "none", row: RING, drawn: "solid" });
  await level("rename");
  await page.getByRole("button", { name: it["common.cancel"], exact: true }).click();

  await page.goto(baseURL!);
  await page.getByRole("button", { name: it["home.settingsA11yLabel"], exact: true }).locator("visible=true").first().click();
  await page.getByRole("tab", { name: it["settings.viewAccount"], exact: true }).click();
  await page.getByRole("button", { name: it["profile.changePasswordAction"], exact: true }).click();
  await level("change password");

  // The keyboard takes half a landscape phone: the fields scroll, Cancel and Save stay put.
  await page.setViewportSize({ width: 844, height: 240 });
  for (const name of [it["common.cancel"], it["common.save"]]) {
    const box = (await page.getByRole("button", { name, exact: true }).boundingBox())!;
    expect(box.y, `${name} starts above the window`).toBeGreaterThanOrEqual(0);
    expect(box.y + box.height, `${name} ends below the window`).toBeLessThanOrEqual(240);
  }
  await page.getByTestId("input-current-password").scrollIntoViewIfNeeded();
  await expect(page.getByTestId("input-current-password")).toBeVisible();
});
