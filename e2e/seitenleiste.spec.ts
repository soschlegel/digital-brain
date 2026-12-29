import { expect, test } from "@playwright/test";

import { createProject, loginAsAdmin, uid, untilLive } from "./support/helpers";

// Playwright blendet Rollbalken sonst aus; der Fehler mit dem waagerechten
// Balken (#171) entstand erst durch die Breite des senkrechten.
test.use({ launchOptions: { ignoreDefaultArgs: ["--hide-scrollbars"] } });

test("Leiste bleibt beim Scrollen stehen, kein waagerechter Überlauf in der eingeklappten Leiste mit vielen Projekten", async ({ page }) => {
  test.setTimeout(240_000);
  await loginAsAdmin(page);
  const tag = uid();
  for (let i = 0; i < 16; i++) await createProject(page, `Leiste ${tag} ${String(i).padStart(2, "0")}`);
  await page.setViewportSize({ width: 1280, height: 800 });
  await untilLive(page, () => page.goto("/einstellungen/app"));
  const sidebar = page.getByTestId("sidebar");
  const list = page.getByTestId("sidebar-scroll");
  await expect(sidebar).toHaveAttribute("data-collapsed", "0");
  // Sonst prüft der Test nichts: Die Liste muss wirklich länger sein als ihr Platz.
  expect(await list.evaluate((el) => el.scrollHeight - el.clientHeight)).toBeGreaterThan(0);

  const m = await page.evaluate(() => {
    window.scrollTo(0, 99999);
    const r = document.getElementById("seitenleiste")!.getBoundingClientRect();
    const main = document.getElementById("inhalt")!.getBoundingClientRect();
    return { top: r.top, bottom: r.bottom, vh: window.innerHeight, page: document.documentElement.scrollHeight, content: Math.ceil(main.height) };
  });
  expect(m.top).toBe(0);
  expect(m.bottom).toBe(m.vh);
  // Nicht höher als der Inhalt (mindestens fensterhoch).
  expect(m.page).toBeLessThanOrEqual(Math.max(m.vh, m.content));

  await page.getByTestId("sidebar-toggle").click();
  await expect(sidebar).toHaveAttribute("data-collapsed", "1");
  const c = await list.evaluate((el) => {
    const middle = (x: Element) => {
      const r = x.getBoundingClientRect();
      return r.left + r.width / 2;
    };
    const symbol = document.querySelector("#seitenleiste nav[aria-label=Hauptnavigation] a")!;
    const tile = el.querySelector("[data-testid=sidebar-project]")!;
    return { over: el.scrollWidth - el.clientWidth, bar: (el as HTMLElement).offsetWidth - el.clientWidth, shift: Math.abs(middle(symbol) - middle(tile)) };
  });
  expect(c.over).toBe(0);
  expect(c.bar).toBe(0); // kein Balken, der Breite nimmt
  expect(c.shift).toBeLessThanOrEqual(1);

  // Tastatur: Der letzte Eintrag rollt beim Fokus ganz ins Bild.
  const last = list.getByTestId("sidebar-project").last();
  await last.focus();
  const seen = await last.evaluate((el) => {
    const r = el.getBoundingClientRect();
    const l = el.closest("[data-testid=sidebar-scroll]")!.getBoundingClientRect();
    return r.top >= l.top && r.bottom <= l.bottom;
  });
  expect(seen).toBe(true);
});
