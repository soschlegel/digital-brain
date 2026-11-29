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
import { createProject, loginAsAdmin, uid } from "./support/helpers";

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
  await suggestion(page, "Sperrmüll").getByTestId("date-suggestion-dismiss").click();
  await expect(suggestion(page, "Sperrmüll")).toHaveCount(0);

  // Aufgabe mit Fälligkeit: „In den Kalender“ im Reiter Aufgaben
  await newNote(page, projectUrl, "Liste", "- [ ] Geschenk kaufen bis übermorgen\n- [ ] ohne Datum");
  await page.goto(`${projectUrl}/aufgaben`);
  const t = page.getByTestId("task-item").filter({ hasText: "Geschenk kaufen" });
  await t.getByTestId("calendar-open").click();
  const d2 = page.getByTestId("calendar-dialog").filter({ visible: true });
  await expect(d2.getByLabel("Titel")).toHaveValue("Geschenk kaufen");
  await expect(d2.getByLabel("Datum")).toHaveValue(berlinDay(2));
  await expect(page.getByTestId("task-item").filter({ hasText: "ohne Datum" }).getByTestId("calendar-open")).toHaveCount(0);

  // Ohne Einschalten auch kein Reiter „Kalender“ in den Einstellungen
  await page.goto("/einstellungen/api-keys");
  await expect(page.getByRole("navigation", { name: "Bereiche" }).getByRole("link", { name: "Kalender" })).toHaveCount(0);
});
