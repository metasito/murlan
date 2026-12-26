// tests/e2e/ariaTwins.spec.ts — the `aria-*` half of lib/a11y.tsx, read off the DOM.
//
// react-native-web forwards accessibility props one at a time, so which of them
// survives is a per-attribute fact about the library and not something the source
// can state. A helper that emitted nothing at all would satisfy any scan of
// lib/a11y.tsx; only a browser knows.
import { test, expect } from "./fixtures";
import { openApp, registerNewAccount, uniqueUsername } from "./helpers/navigation";
import { settled } from "./helpers/settle";
import { openSeededGame } from "./helpers/offlineSeed";
import { Spacing } from "../../lib/tokens";
import { it as copy } from "../../locales/it";

const SETTLE_CEILING_MS = 2_000;

const BOOLEAN = /^(true|false)$/;

test.describe("the aria twins reach the DOM", () => {
  test("the settings modal carries every twin its controls declare", async ({ page, baseURL }) => {
    test.setTimeout(120_000);
    await page.setViewportSize({ width: 900, height: 800 });
    await openApp(page, baseURL!);
    // Sign out, the control carrying `aria-busy`, is offered only to an account.
    await registerNewAccount(page, uniqueUsername("twins"));
    await page.getByRole("button", { name: "Impostazioni" }).first().click();

    // Named controls rather than a count: an attribute that arrived on something
    // else entirely would satisfy a count and prove nothing about this helper.
    const account = page.getByRole("tab", { name: copy["settings.viewAccount"] });
    await expect(account).toHaveAttribute("aria-selected", "false");

    // `aria-pressed` is read off the hand in playedRound.spec.ts; every choice here is a radio.
    await expect(page.getByRole("radio", { name: "Italiano" })).toHaveAttribute(
      "aria-checked",
      "true"
    );

    const slider = page.getByRole("slider").first();
    for (const attr of ["aria-valuenow", "aria-valuemin", "aria-valuemax", "aria-valuetext"]) {
      await expect(slider, `${attr} never reached the DOM`).toHaveAttribute(attr, /.+/);
    }

    await account.click();
    await expect(account).toHaveAttribute("aria-selected", "true");
    const logout = page.getByRole("button", { name: "Esci da questo account" });
    await expect(logout).toBeVisible();
    await expect(logout).toHaveAttribute("aria-busy", BOOLEAN);

    await page.goto(`${baseURL}/rules`);
    await page.getByRole("tab", { name: copy["rules.viewQuestions"], exact: true }).click();
    await expect(page.getByRole("button", { name: copy["rules.faq.q1"] })).toHaveAttribute("aria-expanded", BOOLEAN);
  });

  test("a row of radios is one tab stop that Space and the arrows work", async ({ page, baseURL }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await openApp(page, baseURL!);
    await page.goto(`${baseURL}/lobby?mode=bot`);
    const seats = (n: number) => page.getByRole("radio", { name: `${n} giocatori`, exact: true });
    await expect(seats(4)).toHaveAttribute("tabindex", "0");
    await expect(seats(2)).toHaveAttribute("tabindex", "-1");
    await seats(4).focus();
    await page.keyboard.press("ArrowRight");
    const pairs = page.getByRole("radio", { name: "2 vs 2", exact: true });
    await expect(pairs).toBeChecked();
    await expect(pairs).toBeFocused();
    await page.keyboard.press("ArrowLeft");
    await expect(seats(4)).toBeChecked();
    await seats(3).focus();
    await page.keyboard.press("Space");
    await expect(seats(3)).toBeChecked();
  });

  test("a menu screen is one main landmark", async ({ page, baseURL }) => {
    await openApp(page, baseURL!);
    for (const path of ["/", "/rules"]) {
      await page.goto(`${baseURL}${path}`);
      await expect(page.getByRole("main"), path).toHaveCount(1);
    }
  });

  test("the settings hints do not truncate on the narrowest phone", async ({ page, baseURL }) => {
    test.setTimeout(120_000);
    await page.setViewportSize({ width: 320, height: 568 });
    await openApp(page, baseURL!);
    await registerNewAccount(page, uniqueUsername("hints"));
    await page.getByRole("button", { name: "Impostazioni" }).first().click();
    await expect(page.getByTestId("settings-scroll")).toBeVisible();

    const clipped = await page.getByTestId("settings-scroll").evaluate((root) => {
      const lines = Array.from(root.querySelectorAll<HTMLElement>("*")).filter(
        (el) => getComputedStyle(el).textOverflow === "ellipsis"
      );
      return {
        total: lines.length,
        clipped: lines.filter((el) => el.scrollWidth > el.clientWidth).map((el) => el.textContent),
      };
    });
    expect(clipped.total, "no single-line text found, so this checks nothing").toBeGreaterThan(0);
    expect(clipped.clipped, "a settings label or hint is cut off at 320pt").toEqual([]);

    const clear = () =>
      page.evaluate(([said, group]) => {
        const words = [...document.querySelectorAll('[data-testid="settings-scroll"] *')].find((e) => e.childElementCount === 0 && e.textContent === said)!;
        return document.querySelector(`[role="radiogroup"][aria-label="${group}"] [role="radio"]`)!.getBoundingClientRect().top - words.getBoundingClientRect().bottom;
      }, [copy["settings.turnClockSubtitle"], copy["settings.turnClockA11yLabel"]]);
    await settled(page, SETTLE_CEILING_MS);
    expect(await clear(), "the chips stand clear of the words above them").toBeGreaterThanOrEqual(Spacing.sm);
  });

  test("a control that stays operable is not announced as disabled", async ({ page, baseURL }) => {
    test.setTimeout(180_000);
    await page.setViewportSize({ width: 844, height: 390 });
    await openSeededGame(page, baseURL!, 4);
    const gioca = page.locator('[data-testid="btn-gioca"]');
    const passa = page.locator('[data-testid="btn-passa"]');
    await expect(gioca).toBeVisible();

    // PASSA on the viewer's lead answers a press with the same shake and a spoken reason, so it
    // is operable too, and the reason is in its name.
    await expect(passa).not.toHaveAttribute("aria-disabled", "true");
    await expect(passa).toHaveAttribute("aria-label", /non disponibile: /);

    // GIOCA answers an illegal play with a shake and a spoken reason, so it is
    // operable and reachable, and the refusal is in its name. `aria-disabled`
    // here would be a false claim — and unreachable anyway: react-native-web's
    // Pressable overwrites the attribute with its own `disabled` prop, and that
    // prop would also make the DOM button really disabled.
    await expect(gioca).not.toHaveAttribute("aria-disabled", /.*/);
    await expect(gioca).toHaveAttribute("tabindex", "0");
    await expect(gioca).toHaveAttribute("aria-label", /non disponibile: /);
  });
});
