/**
 * Posteingang (docs/komponenten/posteingang.md) gegen den Schein-IMAP-Server
 * (scripts/imap-fake.mjs, von scripts/e2e.mjs gestartet): Admin schaltet ein
 * (instanzweit → @pflicht), Datenschutzerklärung folgt, Nutzer verbindet
 * zwei Postfächer „Privat“ (falsches Passwort, dann richtig) und „Arbeit“,
 * wählt „Brain“ mit Unterordnern, EINE Liste aus beiden Postfächern mit
 * Kennzeichnung, die Mail aus zwei Labels einmal, Filter nach Postfach und
 * Ordner, Entfernen eines Postfachs lässt das andere stehen, HTML-Mail als Text ohne
 * Bild und ohne Abruf fremder Hosts, Übernahme in ein Topic mit Anhang →
 * Notiz und Datei, Mail als übernommen markiert, doppelte Übernahme erkannt;
 * Admin sieht das Postfach nicht; ausschalten.
 */
import { expect, test, type Page } from "@playwright/test";

import {
  E2E_MAIL_PASSWORD,
  E2E_MAIL_PASSWORD2,
  E2E_MAIL_SUBJECT_HTML,
  E2E_MAIL_SUBJECT_TEXT,
  E2E_MAIL_SUBJECT_WORK,
  E2E_MAIL_USER,
  E2E_MAIL_USER2,
} from "../scripts/imap-fake.mjs";
import { acceptDialogs, createProject, createTopic, inviteUser, loggedInPage, loginAsAdmin, uid } from "./support/helpers";

const ORIGIN = process.env.IMAP_FAKE_ORIGIN ?? "";

async function setInbox(page: Page, on: boolean) {
  await page.goto("/verwaltung");
  const box = page.getByTestId("mail-inbox-settings");
  const status = box.getByTestId("mail-inbox-settings-status");
  if (on && (await status.textContent())?.includes("Ausgeschaltet")) await box.getByRole("button", { name: "Einschalten" }).click();
  if (!on && (await status.textContent())?.includes("Eingeschaltet")) await box.getByRole("button", { name: "Ausschalten" }).click();
  await expect(status).toContainText(on ? "Eingeschaltet" : "Ausgeschaltet");
}

test("Posteingang: einschalten, verbinden, Labels wählen, Mail als Text ansehen, mit Anhang übernehmen @pflicht", async ({ page, browser }) => {
  test.setTimeout(240_000);
  expect(ORIGIN).toMatch(/^127\.0\.0\.1:\d+$/);
  const port = ORIGIN.split(":")[1];
  acceptDialogs(page);
  await loginAsAdmin(page);

  // Standard aus: kein Reiter, Seite gibt es nicht, Datenschutz ohne Mailanbieter.
  await page.goto("/verwaltung");
  await expect(page.getByTestId("mail-inbox-settings-status")).toContainText("Ausgeschaltet");
  expect((await page.goto("/posteingang"))?.status()).toBe(404);
  await page.goto("/datenschutz");
  await expect(page.locator("main")).not.toContainText("Dein E-Mail-Anbieter");

  const email = `posteingang-${uid()}@example.test`;
  await inviteUser(page, email);
  try {
    await setInbox(page, true);
    await page.goto("/datenschutz");
    await expect(page.locator("main")).toContainText("Dein E-Mail-Anbieter");
    await expect(page.locator("main")).toContainText("Posteingang (E-Mail)");

    const user = await loggedInPage(browser, email);
    acceptDialogs(user);
    const foreignHosts: string[] = [];
    user.on("request", (r) => {
      const host = new URL(r.url()).hostname;
      if (host !== "localhost") foreignHosts.push(r.url());
    });

    // Erstes Postfach „Privat“: falsches Passwort → konkrete Meldung, dann richtig.
    await user.goto("/einstellungen/posteingang");
    const fillAccount = async (label: string, username: string, password: string) => {
      const form = user.getByTestId("mail-account-new");
      await form.getByLabel(/^Bezeichnung/).fill(label);
      await form.getByLabel("IMAP-Server").fill("127.0.0.1");
      await form.getByLabel("Port").fill(port);
      await form.getByLabel(/^Benutzername/).fill(username);
      await form.getByLabel("Passwort bzw. App-Passwort").fill(password);
      await form.getByRole("button", { name: "Prüfen und speichern" }).click();
    };
    await fillAccount("Privat", E2E_MAIL_USER, "falsch");
    await expect(user.getByTestId("mail-account-error")).toContainText("Anmeldung abgelehnt");
    await user.getByTestId("mail-account-new").getByLabel("Passwort bzw. App-Passwort").fill(E2E_MAIL_PASSWORD);
    await user.getByTestId("mail-account-new").getByRole("button", { name: "Prüfen und speichern" }).click();
    // Ein neues Postfach führt zu seiner Ordnerwahl; das Passwort kommt nie zurück.
    await expect(user).toHaveURL(/postfach=[a-z0-9]+/);
    await expect(user.getByTestId("mail-account-edit").getByLabel("Passwort bzw. App-Passwort")).toHaveValue("");
    expect(await user.content()).not.toContain(E2E_MAIL_PASSWORD);
    const rows = user.getByTestId("mail-account-row");
    await expect(rows).toHaveCount(1);
    await expect(rows.first()).toContainText("Privat");
    await expect(rows.first()).toContainText("1 Ordner");
    await expect(rows.first().getByTestId("mail-account-state")).toContainText("in Ordnung");

    // Ordner: „Brain“ vorgewählt, [Gmail] (Noselect) fehlt, Unterordner einschließen.
    const choices = user.getByTestId("mail-folder-choices");
    await expect(choices.getByLabel("Ordner Brain", { exact: true })).toBeChecked();
    await expect(choices.getByLabel("Ordner Rechnungen", { exact: true })).toBeVisible();
    await expect(choices.getByLabel("Ordner [Gmail]", { exact: true })).toHaveCount(0);
    await choices.getByLabel("Unterordner von Brain einschließen").check();
    await user.getByRole("button", { name: "Ordner speichern" }).click();
    await expect(user.getByText("Gespeichert: 1 Ordner.")).toBeVisible();

    // Zweites Postfach „Arbeit“ (zweites Konto im Schein-Server).
    await user.getByTestId("mail-add-account").click();
    await fillAccount("Arbeit", E2E_MAIL_USER2, E2E_MAIL_PASSWORD2);
    await expect(rows).toHaveCount(2);
    await expect(rows.nth(1)).toContainText("Arbeit");
    expect(await user.content()).not.toContain(E2E_MAIL_PASSWORD2);

    // Punkt in der Seitenleiste erscheint. Noch nie abgerufen: Kachel ohne Zahl
    // (beim Seitenaufruf wird kein IMAP gefragt).
    await user.goto("/");
    const nav = user.getByRole("navigation", { name: "Hauptnavigation" });
    await expect(user.getByTestId("tile-inbox")).toContainText("Öffnen");
    await nav.getByRole("link", { name: "Posteingang" }).click();
    await expect(user).toHaveURL(/\/posteingang$/);

    // EINE Liste aus beiden Postfächern, je Mail das Postfach; die Rechnung einmal mit beiden Labels.
    const items = user.getByTestId("mail-item");
    await expect(items).toHaveCount(3);
    // Jetzt liegen beide Listen im Zwischenspeicher: Zahl über alle Postfächer an Punkt und Kachel.
    await user.goto("/");
    await expect(user.getByTestId("tile-inbox")).toContainText("3 Mails");
    await expect(nav.getByRole("link", { name: /Posteingang/ }).getByTestId("nav-count")).toContainText("3");
    await nav.getByRole("link", { name: /Posteingang/ }).click();
    await expect(items).toHaveCount(3);
    await expect(user.getByTestId("mail-list")).not.toContainText("Nur im Posteingang");
    await expect(items.first().getByTestId("mail-item-subject")).toHaveText(E2E_MAIL_SUBJECT_WORK);
    await expect(items.first().getByTestId("mail-item-account")).toHaveText("Arbeit");
    const invoice = items.filter({ hasText: E2E_MAIL_SUBJECT_HTML });
    await expect(invoice).toHaveCount(1);
    await expect(invoice.getByTestId("mail-item-account")).toHaveText("Privat");
    await expect(invoice.getByTestId("mail-item-folders")).toHaveText("Brain · Brain › Rechnungen");
    await expect(invoice.getByTestId("mail-item-attachments")).toBeVisible();
    await expect(items.filter({ hasText: E2E_MAIL_SUBJECT_TEXT })).toHaveCount(1);

    // Filter nach Postfach, dann nach Ordner.
    await user.getByLabel("Filter", { exact: true }).selectOption({ label: "Arbeit — alle Ordner" });
    await user.getByRole("button", { name: "Filtern" }).click();
    await expect(items).toHaveCount(1);
    await expect(items.first()).toContainText(E2E_MAIL_SUBJECT_WORK);
    await user.getByLabel("Filter", { exact: true }).selectOption({ label: "Privat › Brain › Rechnungen (1)" });
    await user.getByRole("button", { name: "Filtern" }).click();
    await expect(items).toHaveCount(1);
    await expect(items.first()).toContainText(E2E_MAIL_SUBJECT_HTML);

    // Detail: HTML-Mail als Text, kein Bild, keine Skripte, Links nur http(s).
    await items.first().getByTestId("mail-item-subject").click();
    await expect(user.getByTestId("mail-subject")).toHaveText(E2E_MAIL_SUBJECT_HTML);
    await expect(user.getByTestId("mail-html-hint")).toBeVisible();
    const text = user.getByTestId("mail-text");
    await expect(text).toContainText("anbei die Rechnung für Dezember.");
    await expect(text).toContainText("[Bild: Logo]");
    await expect(text).not.toContainText("alert(1)");
    await expect(text).not.toContainText("color:red");
    await expect(user.locator("main img")).toHaveCount(0);
    await expect(text.getByRole("link", { name: "https://example.org/konto" })).toHaveAttribute("rel", "noopener noreferrer nofollow");
    await expect(text.locator('a[href^="javascript"]')).toHaveCount(0);
    await expect(user.getByTestId("mail-attachment")).toContainText("rechnung-dezember.pdf");

    // Übernehmen in ein Topic mit Anhang.
    const project = `E2E Post ${uid()}`;
    const detailUrl = user.url();
    await createProject(user, project);
    await createTopic(user, "Rechnungen");
    await user.goto(detailUrl);
    await user.getByLabel("Ziel").selectOption({ label: `${project} › Rechnungen` });
    await expect(user.getByLabel("Titel der Notiz")).toHaveValue(E2E_MAIL_SUBJECT_HTML);
    await expect(user.getByRole("checkbox", { name: /rechnung-dezember\.pdf/ })).toBeChecked();
    await user.getByRole("button", { name: "Als Notiz übernehmen" }).click();
    await expect(user).toHaveURL(/\/topics\/rechnungen\/notizen\/[a-z0-9]+$/);
    await expect(user.locator("main")).toContainText("Gartenbau Beispiel (rechnung@example.org)");
    await expect(user.locator("main")).toContainText("anbei die Rechnung für Dezember.");
    await user.locator("main").getByRole("link", { name: "rechnung-dezember.pdf" }).click();
    await expect(user).toHaveURL(/\/dateien\/[a-z0-9]+$/);
    await expect(user.locator("main")).toContainText("rechnung-dezember.pdf");

    // Liste: als übernommen markiert; erneut übernehmen wird erkannt.
    await user.goto("/posteingang");
    await user.getByTestId("mail-refresh").click();
    await expect(user.getByTestId("mail-item").filter({ hasText: E2E_MAIL_SUBJECT_HTML }).getByTestId("mail-item-imported")).toBeVisible();
    await user.goto(detailUrl);
    await expect(user.getByTestId("mail-imported")).toContainText("Schon übernommen");
    await user.getByLabel("Ziel").selectOption({ label: `${project} › Rechnungen` });
    await user.getByRole("button", { name: "Als Notiz übernehmen" }).click();
    await expect(user.getByTestId("mail-import-duplicate")).toContainText("schon übernommen");

    // Übernahme auch aus dem zweiten Postfach.
    await user.goto("/posteingang");
    await user.getByTestId("mail-item").filter({ hasText: E2E_MAIL_SUBJECT_WORK }).getByTestId("mail-item-subject").click();
    await expect(user.getByTestId("mail-account")).toHaveText("Arbeit");
    await user.getByLabel("Ziel").selectOption({ label: project });
    await user.getByRole("button", { name: "Als Notiz übernehmen" }).click();
    await expect(user).toHaveURL(/\/notizen\/[a-z0-9]+$/);
    await expect(user.locator("main")).toContainText("Anbei unser Angebot.");

    // „Arbeit“ entfernen: „Privat“ bleibt, die Liste zeigt nur noch dessen Mails.
    await user.goto("/einstellungen/posteingang");
    const workRow = user.getByTestId("mail-account-row").filter({ has: user.getByTestId("mail-account-label").getByText("Arbeit", { exact: true }) });
    await expect(workRow).toHaveCount(1);
    await workRow.getByRole("button", { name: "Entfernen" }).click();
    await expect(user.getByTestId("mail-account-row")).toHaveCount(1);
    await expect(user.getByTestId("mail-account-row")).toContainText("Privat");
    await user.goto("/posteingang");
    await expect(user.getByTestId("mail-item")).toHaveCount(2);
    await expect(user.getByTestId("mail-list")).not.toContainText(E2E_MAIL_SUBJECT_WORK);

    // Mobil: kein waagerechtes Scrollen.
    await user.setViewportSize({ width: 360, height: 740 });
    await user.goto("/posteingang");
    await expect(user.getByTestId("mail-list")).toBeVisible();
    expect(await user.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true);

    expect(foreignHosts).toEqual([]);
    await user.context().close();

    // Admin hat kein Postfach und sieht das der Person nicht.
    await page.goto("/posteingang");
    await expect(page.getByTestId("mail-not-connected")).toBeVisible();
  } finally {
    await setInbox(page, false);
  }
  expect((await page.goto("/einstellungen/posteingang"))?.status()).toBe(404);
});
