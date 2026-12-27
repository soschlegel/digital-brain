/**
 * Menü „Mehr“ der Detailseiten (Issue #157, docs/komponenten/oberflaeche.md#aufklappmenüs):
 * bleibt am Handy über der unteren Leiste und scrollt in sich, ohne die Seite
 * dahinter zu bewegen; ebenso im niedrigen Fenster am Computer; geht ohne
 * JavaScript; Reihenfolge der Abschnitte an Notiz, Link und Datei gleich.
 */
import { devices, expect, test, type Page } from "@playwright/test";

import { createProject, createTopic, loginAsAdmin, openMoreMenu, openProjectId, uid } from "./support/helpers";

const ORDER = ["Details", "Öffentlich teilen", "Später wieder zeigen", "Umbenennen", "Verschieben", "Checkliste", "Eingang", "Archiv", "Löschen"];

/** Projekt mit Topic (Ziel zum Verschieben), einer langen Notiz und einer Datei; liefert die Adressen. */
async function setup(page: Page): Promise<{ note: string; file: string }> {
  await createProject(page, `E2E Mehr ${uid()}`);
  const url = page.url();
  const headers = { Origin: new URL(url).origin };
  const projectId = await openProjectId(page);
  await createTopic(page, "Ablage");
  const note = await page.request.post("/api/notizen", { data: { projectId, title: "Lange Notiz", content: "Ein Absatz.\n\n".repeat(120) }, headers });
  const file = await page.request.put(`/api/files?projectId=${projectId}&name=probe.txt`, { data: "Text", headers: { ...headers, "Content-Type": "text/plain" } });
  return { note: `${url}/notizen/${(await note.json()).id as string}`, file: `${url}/dateien/${(await file.json()).id as string}` };
}

const menu = (page: Page) => page.getByTestId("content-more").locator(":scope > div");

const state = (page: Page) =>
  menu(page).evaluate((el) => ({ page: Math.round(window.scrollY), bottom: el.getBoundingClientRect().bottom, inner: el.scrollTop, innerMax: el.scrollHeight - el.clientHeight }));

/** Mit dem Finger im Menü nach oben wischen (weiter nach unten lesen) — echte Touch-Ereignisse, damit auch das Durchreichen an die Seite geprüft ist. */
async function swipeUp(page: Page) {
  const box = (await menu(page).boundingBox())!;
  const cdp = await page.context().newCDPSession(page);
  const x = box.x + 8;
  const from = box.y + box.height - 10;
  const length = box.height * 0.8;
  await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x, y: from }] });
  for (let i = 1; i <= 12; i++) {
    await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x, y: from - (length * i) / 12 }] });
    await page.waitForTimeout(16);
  }
  await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  await page.waitForTimeout(400);
  await cdp.detach();
}

const titles = (page: Page) => menu(page).locator("section").evaluateAll((all) => all.map((s) => s.querySelector("h3")?.textContent ?? s.getAttribute("aria-label") ?? ""));

test.describe("Handy", () => {
  const pixel = devices["Pixel 7"];
  test.use({ viewport: { width: 390, height: 800 }, userAgent: pixel.userAgent, deviceScaleFactor: pixel.deviceScaleFactor, isMobile: true, hasTouch: true });

  test("scrollt in sich, die Seite dahinter bleibt stehen; Reihenfolge der Abschnitte", async ({ page }) => {
    await loginAsAdmin(page);
    const { note, file } = await setup(page);
    await page.goto(note);
    await page.evaluate(() => window.scrollTo(0, 60));
    await openMoreMenu(page);
    const bar = (await page.getByTestId("bottom-nav").boundingBox())!;
    await expect.poll(async () => (await state(page)).bottom).toBeLessThanOrEqual(bar.y);
    const before = await state(page);
    expect(before.innerMax).toBeGreaterThan(0);

    // Bis ans Ende und darüber hinaus wischen.
    for (let i = 0; i < 6; i++) await swipeUp(page);
    const after = await state(page);
    expect(after.inner).toBeGreaterThanOrEqual(before.innerMax - 1);
    expect(after.page).toBe(before.page);
    expect(after.bottom).toBeLessThanOrEqual(bar.y);
    const del = (await page.getByRole("button", { name: "Notiz löschen" }).boundingBox())!;
    expect(del.y + del.height).toBeLessThanOrEqual(bar.y);

    const noteTitles = await titles(page);
    expect(noteTitles).toEqual(ORDER.filter((t) => noteTitles.includes(t)));
    expect(noteTitles).toEqual(expect.arrayContaining(["Öffentlich teilen", "Später wieder zeigen", "Verschieben", "Checkliste", "Archiv", "Löschen"]));

    // Escape schließt und gibt den Fokus zurück, ein Tipp daneben schließt ebenso.
    await page.keyboard.press("Escape");
    await expect(menu(page)).toBeHidden();
    await expect(page.getByTestId("content-more").locator("summary")).toBeFocused();
    await openMoreMenu(page);
    await page.touchscreen.tap(5, 500);
    await expect(menu(page)).toBeHidden();

    await page.goto(file);
    await openMoreMenu(page);
    const fileTitles = await titles(page);
    expect(fileTitles).toEqual(ORDER.filter((t) => fileTitles.includes(t)));
    expect(fileTitles).toEqual(expect.arrayContaining(["Später wieder zeigen", "Umbenennen", "Verschieben", "Löschen"]));
  });

  test("ohne JavaScript: Menü klappt auf, sein Ende ist über der unteren Leiste erreichbar", async ({ page, browser }) => {
    await loginAsAdmin(page);
    const { note } = await setup(page);
    const ctx = await browser.newContext({ javaScriptEnabled: false, viewport: { width: 390, height: 800 }, storageState: await page.context().storageState() });
    const noJs = await ctx.newPage();
    await noJs.goto(note);
    await noJs.getByTestId("content-more").locator("summary").click();
    const del = noJs.getByRole("button", { name: "Notiz löschen" });
    await del.scrollIntoViewIfNeeded();
    await noJs.mouse.move(195, 400);
    await noJs.mouse.wheel(0, 300);
    const bar = (await noJs.getByTestId("bottom-nav").boundingBox())!;
    await expect.poll(async () => { const b = (await del.boundingBox())!; return b.y + b.height; }).toBeLessThanOrEqual(bar.y);
    await ctx.close();
  });
});

test("Niedriges Fenster am Computer: Das Mausrad bewegt nur das Menü", async ({ page }) => {
  await loginAsAdmin(page);
  const { note } = await setup(page);
  await page.setViewportSize({ width: 1280, height: 480 });
  await page.goto(note);
  await openMoreMenu(page);
  await expect.poll(async () => (await state(page)).bottom).toBeLessThanOrEqual(480);
  const box = (await menu(page).boundingBox())!;
  await page.mouse.move(box.x + 40, box.y + 60);
  for (let i = 0; i < 12; i++) {
    await page.mouse.wheel(0, 400);
    await page.waitForTimeout(50);
  }
  const after = await state(page);
  expect(after.inner).toBeGreaterThanOrEqual(after.innerMax - 1);
  expect(after.page).toBe(0);
});
