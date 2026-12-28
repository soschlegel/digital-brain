/**
 * Termine aus Notizen (docs/komponenten/kalender.md): „Morgen Besuch Eltern“
 * → Vorschlag mit dem Datum relativ zum Anlegen; Bestätigungsdialog; Weg 1
 * (Link mit den erwarteten Parametern, .ics lädt, „Im Kalender“, „Kein
 * Termin“); Aufgaben mit Fälligkeit; ohne Einschalten ist Weg 2 unsichtbar.
 * Weg 2 gegen den Schein-Server: unten (@pflicht, instanzweiter Schalter).
 */
import { readFileSync } from "node:fs";

import { expect, test, type Page } from "@playwright/test";

import { berlinDay, shortDay, withDb } from "./support/db";
import { fillNote } from "./support/editor";
import { createProject, createTopic, expand, loginAsAdmin, uid, setSwitch } from "./support/helpers";

async function newNote(page: Page, base: string, title: string, content: string): Promise<string> {
  await page.goto(`${base}/notizen/neu`);
  await page.getByLabel("Titel").fill(title);
  await fillNote(page, content);
  await page.getByRole("button", { name: "Anlegen" }).click();
  await expect(page.getByTestId("note-title")).toHaveText(title);
  return page.url();
}

function suggestion(page: Page, title: string) {
  return page.getByTestId("date-suggestion").filter({ has: page.getByTestId("date-suggestion-title").getByText(title, { exact: true }) });
}

test("Terminvorschlag: Datum relativ zum Anlegen, Dialog, Google-Link, .ics, Im Kalender, Kein Termin", async ({ page }) => {
  test.setTimeout(120_000);
  // Externe Seite nie wirklich laden: der Link ist nur eine Navigation.
  await page.context().route("https://calendar.google.com/**", (r) => r.fulfill({ status: 200, contentType: "text/html", body: "<title>Kalender</title>ok" }));
  await loginAsAdmin(page);
  await createProject(page, `E2E Kalender ${uid()}`);
  const projectUrl = page.url();
  const noteUrl = await newNote(page, projectUrl, "Wochenende", "Morgen Besuch Eltern\n\nin 3 Tagen Sperrmüll\n\nGuten Morgen zusammen");
  const noteId = noteUrl.split("/").pop()!;

  // Heute angelegt → morgen
  await expect(page.getByTestId("date-suggestion")).toHaveCount(2);
  await expect(suggestion(page, "Besuch Eltern").getByTestId("date-suggestion-when")).toHaveText(shortDay(berlinDay(1)));
  // Vor einem Tag geschrieben → „morgen“ ist heute
  await withDb((c) => c.query(`UPDATE "NoteVersion" SET "createdAt" = "createdAt" - interval '1 day' WHERE "noteId" = $1`, [noteId]));
  await page.reload();
  await expect(suggestion(page, "Besuch Eltern").getByTestId("date-suggestion-when")).toHaveText(shortDay(berlinDay(0)));
  await expect(suggestion(page, "Sperrmüll").getByTestId("date-suggestion-when")).toHaveText(shortDay(berlinDay(2)));

  // Eine aufklappbare Zeile statt einer Karte je Termin
  await expect(page.getByTestId("date-suggestions-summary")).toContainText("erkannt");
  await expect(suggestion(page, "Besuch Eltern")).toBeHidden();
  await expand(page, "date-suggestions");

  // Dialog: vorausgefüllt, änderbar
  await suggestion(page, "Besuch Eltern").getByTestId("calendar-open").click();
  const dialog = page.getByTestId("calendar-dialog").filter({ visible: true });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByLabel("Titel")).toHaveValue("Besuch Eltern");
  await expect(dialog.getByLabel("Datum")).toHaveValue(berlinDay(0));
  await expect(dialog.getByLabel("Ganztägig")).toBeChecked();
  await expect(dialog.getByLabel("Beschreibung")).toHaveValue(new RegExp(`Notiz: http://localhost:\\d+/projekte/.+/notizen/${noteId}$`));
  // Weg 2 ist ohne Einschalten unsichtbar
  await expect(dialog.getByTestId("calendar-direct")).toHaveCount(0);
  await expect(dialog.getByTestId("calendar-direct-hint")).toHaveCount(0);

  const day = berlinDay(0).replace(/-/g, "");
  const next = berlinDay(1).replace(/-/g, "");
  let href = new URL((await dialog.getByTestId("calendar-google-link").getAttribute("href"))!);
  expect(href.origin + href.pathname).toBe("https://calendar.google.com/calendar/render");
  expect(href.searchParams.get("action")).toBe("TEMPLATE");
  expect(href.searchParams.get("text")).toBe("Besuch Eltern");
  expect(href.searchParams.get("dates")).toBe(`${day}/${next}`);
  expect(href.searchParams.get("details")).toContain(`/notizen/${noteId}`);
  expect(href.searchParams.has("ctz")).toBe(false);
  await expect(dialog.getByTestId("calendar-google-link")).toHaveAttribute("target", "_blank");

  await dialog.getByLabel("Ganztägig").uncheck();
  await dialog.getByLabel("Uhrzeit").fill("15:30");
  await dialog.getByLabel("Dauer").selectOption("90");
  await dialog.getByLabel("Titel").fill("Besuch bei den Eltern");
  href = new URL((await dialog.getByTestId("calendar-google-link").getAttribute("href"))!);
  expect(href.searchParams.get("dates")).toBe(`${day}T153000/${day}T170000`);
  expect(href.searchParams.get("ctz")).toBe("Europe/Berlin");
  expect(href.searchParams.get("text")).toBe("Besuch bei den Eltern");

  // .ics lädt
  const [download] = await Promise.all([page.waitForEvent("download"), dialog.getByTestId("calendar-ics").click()]);
  const ics = readFileSync((await download.path())!, "utf8");
  expect(ics).toContain("BEGIN:VEVENT");
  expect(ics).toContain("SUMMARY:Besuch bei den Eltern");
  expect(ics).toMatch(/DTSTART:\d{8}T\d{6}Z/);
  expect(download.suggestedFilename()).toMatch(/\.ics$/);

  // Google-Link öffnen (neuer Tab, abgefangen) → „Im Kalender“
  const [popup] = await Promise.all([page.waitForEvent("popup"), dialog.getByTestId("calendar-google-link").click()]);
  await popup.close();
  await expect(dialog.getByTestId("calendar-message")).toContainText("Google Kalender geöffnet");
  await dialog.getByRole("button", { name: "Schließen" }).click();
  await page.reload();
  await expect(suggestion(page, "Besuch Eltern").getByTestId("date-suggestion-mark")).toContainText("Im Kalender · über den Google-Link");

  // Kein Termin
  await expand(page, "date-suggestions");
  await suggestion(page, "Sperrmüll").getByTestId("date-suggestion-dismiss").click();
  await expect(suggestion(page, "Sperrmüll")).toHaveCount(0);

  // Aufgabe mit Fälligkeit: „In den Kalender“ im Reiter Aufgaben
  await newNote(page, projectUrl, "Liste", "- [ ] Geschenk kaufen bis @übermorgen\n- [ ] ohne Datum");
  await page.goto(`${projectUrl}/aufgaben`);
  const t = page.getByTestId("task-item").filter({ hasText: "Geschenk kaufen" });
  await t.getByTestId("calendar-open").click();
  const d2 = page.getByTestId("calendar-dialog").filter({ visible: true });
  await expect(d2.getByLabel("Titel")).toHaveValue("Geschenk kaufen");
  await expect(d2.getByLabel("Datum")).toHaveValue(berlinDay(2));
  await expect(page.getByTestId("task-item").filter({ hasText: "ohne Datum" }).getByTestId("calendar-open")).toHaveCount(0);

  // Ohne Einschalten auch kein Reiter „Kalender“ in den Einstellungen
  await page.goto("/einstellungen/api-keys");
  await expect(page.getByRole("navigation", { name: "Einstellungen" }).getByRole("link", { name: "Kalender", exact: true })).toHaveCount(0);
});

test("Weg 2 gegen den Schein-Server: einschalten, verbinden, Zielkalender je Topic, eintragen, trennen @pflicht", async ({ page }) => {
  test.setTimeout(120_000);
  const fake = process.env.GOOGLE_FAKE_URL!;
  expect(fake).toMatch(/^http:\/\/127\.0\.0\.1:\d+$/);
  page.on("dialog", (d) => void d.accept());
  await loginAsAdmin(page);
  try {
    await directCalendarFlow(page, fake);
  } finally {
    // Instanzweiter Schalter: auch nach einem Fehlschlag wieder aus.
    await page.goto("/verwaltung");
    await setSwitch(page.getByTestId("calendar-settings"), false);
  }
});

/** Ablauf des Tests darüber; schaltet Weg 2 selbst ein und am Ende wieder aus. */
async function directCalendarFlow(page: Page, fake: string) {
  // Einschalten in der Verwaltung (Standard aus)
  await page.goto("/verwaltung");
  const box = page.getByTestId("calendar-settings");
  await expect(box.getByTestId("calendar-settings-status")).toContainText("Ausgeschaltet");
  await setSwitch(box, true);
  await expect(box.getByTestId("calendar-settings-status")).toContainText("Eingeschaltet");

  // Verbinden: eigener OAuth-Ablauf (Schein-Server stimmt sofort zu)
  await page.goto("/einstellungen/api-keys");
  await page.getByRole("navigation", { name: "Einstellungen" }).getByRole("link", { name: "Kalender", exact: true }).click();
  await expect(page).toHaveURL(/\/einstellungen\/kalender$/);
  await page.getByTestId("calendar-connect").click();
  await expect(page).toHaveURL(/\/einstellungen\/kalender\?verbunden=1$/);
  await expect(page.getByTestId("calendar-connection-status")).toContainText("Verbunden mit schein@example.org");

  // Zielkalender je Topic
  const name = `E2E Kalender Weg2 ${uid()}`;
  await createProject(page, name);
  const projectUrl = page.url();
  await createTopic(page, "Familie");
  await page.goto("/einstellungen/kalender");
  const row = page.getByTestId("calendar-target").filter({ hasText: `${name} › Familie` });
  await row.getByLabel(`Zielkalender für ${name} › Familie`).selectOption({ label: "Familie" });
  await row.getByRole("button", { name: "Speichern" }).click();
  await expect(row.getByText("Gespeichert.")).toBeVisible();

  // Eintragen aus der Notiz
  await newNote(page, `${projectUrl}/topics/familie`, "Planung", "Morgen Besuch Eltern");
  const s = suggestion(page, "Besuch Eltern");
  await expand(page, "date-suggestions");
  await s.getByTestId("calendar-open").click();
  const dialog = page.getByTestId("calendar-dialog").filter({ visible: true });
  await dialog.getByTestId("calendar-direct").click();
  await expect(dialog.getByTestId("calendar-message")).toContainText("Im Kalender „Familie“ eingetragen.");
  await dialog.getByRole("button", { name: "Schließen" }).click();
  await page.reload();
  await expect(suggestion(page, "Besuch Eltern").getByTestId("date-suggestion-mark")).toContainText("Im Kalender · direkt eingetragen");
  const state = (await (await fetch(`${fake}/_test/state`)).json()) as { events: Array<{ summary: string; calendarId: string; start: { date?: string } }>; revoked: string[] };
  expect(state.events.at(-1)).toMatchObject({ summary: "Besuch Eltern", calendarId: "familie@group.calendar.google.com", start: { date: berlinDay(1) } });

  // Ort ohne Zielkalender: Hinweis statt Knopf
  await newNote(page, projectUrl, "Projekt direkt", "übermorgen Zahnarzt");
  await expand(page, "date-suggestions");
  await suggestion(page, "Zahnarzt").getByTestId("calendar-open").click();
  const d2 = page.getByTestId("calendar-dialog").filter({ visible: true });
  await expect(d2.getByTestId("calendar-direct")).toHaveCount(0);
  await expect(d2.getByTestId("calendar-direct-hint")).toContainText("Zielkalender für diesen Ort wählen");
  await d2.getByRole("button", { name: "Schließen" }).click();

  // Trennen: Widerruf beim Schein-Server
  await page.goto("/einstellungen/kalender");
  await page.getByRole("button", { name: "Trennen" }).click();
  await expect(page.getByTestId("calendar-connect")).toHaveText("Google-Konto verbinden");
  const after = (await (await fetch(`${fake}/_test/state`)).json()) as { revoked: string[] };
  expect(after.revoked.length).toBeGreaterThan(state.revoked.length);

  // Wieder ausschalten: Reiter verschwindet
  await page.goto("/verwaltung");
  await setSwitch(page.getByTestId("calendar-settings"), false);
  await expect(page.getByTestId("calendar-settings-status")).toContainText("Ausgeschaltet");
  await page.goto("/einstellungen/api-keys");
  await expect(page.getByRole("navigation", { name: "Einstellungen" }).getByRole("link", { name: "Kalender", exact: true })).toHaveCount(0);
}

test.describe("Mobil", () => {
  test.use({ viewport: { width: 360, height: 740 }, isMobile: true, hasTouch: true });

  test("Terminvorschlag und Dialog am Handy ohne waagerechtes Scrollen", async ({ page }) => {
    await loginAsAdmin(page);
    await createProject(page, `E2E Kalender mobil ${uid()}`);
    const projectUrl = page.url();
    await newNote(page, projectUrl, "Wochenende mit einem langen Titel", "Morgen Besuch Eltern zum Kaffee mit der ganzen Familie und Kuchen\n\nFreitag 18 Uhr Kino");
    await expect(page.getByTestId("date-suggestion")).toHaveCount(2);
    const overflow = async (label: string) => {
      const m = await page.evaluate(() => ({ sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth }));
      expect(m.sw, `${label}: scrollWidth ${m.sw} > clientWidth ${m.cw}`).toBeLessThanOrEqual(m.cw);
    };
    await overflow("Notiz mit Vorschlägen");
    await page.screenshot({ path: test.info().outputPath("termin-mobil.png"), fullPage: true });
    await expand(page, "date-suggestions");
    await overflow("Notiz mit aufgeklappten Vorschlägen");
    await page.getByTestId("date-suggestion").first().getByTestId("calendar-open").tap();
    const dialog = page.getByTestId("calendar-dialog").filter({ visible: true });
    await expect(dialog).toBeVisible();
    const box = (await dialog.boundingBox())!;
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(360);
    await page.screenshot({ path: test.info().outputPath("termin-dialog-mobil.png") });
  });
});
