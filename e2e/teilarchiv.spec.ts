/**
 * Teilarchiv (lib/access Regel 7a/7b): ein Topic archivieren (Profil →
 * Archiv, Hinweis, „Archivierte Topics“ in der Übersicht, Schreibversuch
 * scheitert, Wiederherstellen; Meldung am Handy innerhalb der Karte,
 * Issue #121) und Notizen einzeln bzw. per Auswahl archivieren („Archiv (n)“,
 * Hinweis, Wiederherstellen, Suche mit und ohne Archiv).
 */
import { expect, test } from "@playwright/test";

import { fillNote } from "./support/editor";
import { acceptDialogs, createProject, createTopic, expectMoreMenuDone, loginAsAdmin, openMoreMenu, openSettings, sections, uid } from "./support/helpers";

test("Topic archivieren: Hinweis, Übersicht „Archivierte Topics“, Schreibsperre, Wiederherstellen", async ({ page }) => {
  test.setTimeout(150_000);
  acceptDialogs(page);
  const name = `E2E Teilarchiv ${uid()}`;
  await loginAsAdmin(page);
  await createProject(page, name);
  const url = page.url();
  await createTopic(page, "Erledigt");
  await createTopic(page, "Laufend");

  await page.getByTestId("topic-list").getByRole("link", { name: "Erledigt", exact: true }).click();
  // Erst nach dem Wechsel lesen — sonst ist es noch die Adresse des Projekts.
  await page.waitForURL(/\/topics\//);
  const topicUrl = page.url();
  await openSettings(page, "Profil");
  const card = page.getByTestId("topic-archive");
  await card.getByRole("button", { name: "Archivieren" }).click();
  await expect(page.getByTestId("archived-topic-notice")).toContainText("Dieses Topic ist archiviert");
  await expect(card.getByRole("button", { name: "Wiederherstellen" })).toBeVisible();
  // Meldung neben dem Knopf bleibt in der Karte (Issue #121).
  const box = (await card.boundingBox())!;
  const status = card.getByRole("status");
  if (await status.count()) {
    const sb = (await status.boundingBox())!;
    expect(sb.x + sb.width).toBeLessThanOrEqual(box.x + box.width + 1);
  }

  // Inhalte: keine Anlege-Knöpfe.
  await page.goto(topicUrl);
  await sections(page).getByRole("link", { name: "Notizen", exact: true }).click();
  await expect(page.getByRole("link", { name: "+ Notiz" })).toHaveCount(0);

  // Übersicht: nicht in der Liste, eingeklappt unter „Archivierte Topics“.
  await page.goto(url);
  await expect(page.getByTestId("topic-list").getByRole("link", { name: "Erledigt", exact: true })).toHaveCount(0);
  const archived = page.getByTestId("archived-topics");
  await expect(archived.locator("summary")).toContainText("Archivierte Topics (1)");
  await archived.locator("summary").click();
  await expect(archived.getByRole("link", { name: /Erledigt/ })).toBeVisible();

  // Direkter Weg zum Anlegen: nicht erreichbar (Schreibrecht durch das Archiv gedeckelt).
  const res = await page.goto(`${topicUrl}/notizen/neu`);
  expect(res?.status()).toBe(404);

  // Wiederherstellen.
  await page.goto(`${topicUrl}/profil`);
  await page.getByTestId("topic-archive").getByRole("button", { name: "Wiederherstellen" }).click();
  await expect(page.getByTestId("archived-topic-notice")).toHaveCount(0);
  await page.goto(url);
  await expect(page.getByTestId("topic-list").getByRole("link", { name: "Erledigt", exact: true })).toBeVisible();
});

test("Notizen archivieren: einzeln über „Mehr“, per Auswahl, „Archiv (n)“, Suche, Wiederherstellen", async ({ page }) => {
  test.setTimeout(150_000);
  acceptDialogs(page);
  const name = `E2E Notizarchiv ${uid()}`;
  const word = `archivwort${uid()}`;
  await loginAsAdmin(page);
  await createProject(page, name);
  const url = page.url();
  for (const title of ["Eins", "Zwei", "Drei"]) {
    await page.goto(`${url}/notizen/neu`);
    await page.getByLabel("Titel").fill(`${title} ${word}`);
    await fillNote(page, `- [ ] Aufgabe ${title}\n\n${word}`);
    await page.getByRole("button", { name: "Anlegen" }).click();
    await expect(page.getByTestId("note-title")).toContainText(title);
  }

  // Einzeln: „Mehr“ → Archiv.
  await page.goto(`${url}/notizen`);
  await page.getByTestId("note-row").filter({ hasText: "Eins" }).getByRole("link").click();
  await page.getByTestId("content-more").locator("summary").click();
  await page.getByTestId("archive-explain").waitFor();
  await page.getByRole("button", { name: "Archivieren", exact: true }).click();
  await expectMoreMenuDone(page, "Die Notiz ist archiviert");
  // Wiederherstellen im Hinweis meldet sich genauso; danach wieder archivieren.
  await page.getByTestId("archived-entry-notice").getByRole("button", { name: "Wiederherstellen" }).click();
  await expectMoreMenuDone(page, "Die Notiz ist wiederhergestellt.");
  await expect(page.getByTestId("archived-entry-notice")).toHaveCount(0);
  await openMoreMenu(page);
  await page.getByRole("button", { name: "Archivieren", exact: true }).click();
  await expect(page.getByTestId("archived-entry-notice")).toBeVisible();
  // exact: In der Seitenleiste kann ein Projekt eines anderen Tests „… bearbeiten …“ heißen.
  await expect(page.getByRole("link", { name: "Bearbeiten", exact: true })).toHaveCount(0);

  // Liste: fehlt, „Archiv (1)“.
  await page.goto(`${url}/notizen`);
  await expect(page.getByTestId("note-row")).toHaveCount(2);
  await expect(page.getByTestId("archive-list-link")).toHaveText("Archiv (1)");

  // Per Auswahl.
  await page.getByTestId("select-mode").click();
  await page.getByTestId("note-row").filter({ hasText: "Zwei" }).click();
  await page.getByTestId("bulk-archive").click();
  await expect(page.getByTestId("toast")).toContainText("archiviert");
  await expect(page.getByTestId("note-row")).toHaveCount(1);

  // Aufgaben: nur die aktive Notiz.
  await page.goto(`${url}/aufgaben`);
  await expect(page.getByText("Aufgabe Drei")).toBeVisible();
  await expect(page.getByText("Aufgabe Eins")).toHaveCount(0);

  // Suche: mit Archiv gekennzeichnet und hinten, ohne Archiv weg.
  // Nur die Treffer mit dem eigenen Wort zählen: Die Suche liefert daneben auch
  // Bedeutungstreffer aus den Daten anderer Tests.
  const own = () => page.getByTestId("search-hit").filter({ hasText: word });
  // Die Warteschlange teilen sich alle Specs: Der Index kann noch hinterherhinken, deshalb neu laden.
  await expect(async () => {
    await page.goto(`/suche?q=${word}`);
    await expect(own()).toHaveCount(3, { timeout: 2000 });
  }).toPass({ timeout: 60_000 });
  await expect(own().first()).not.toContainText("archiviert");
  await expect(own().last().getByTestId("search-hit-mark")).toHaveText("archiviert");
  await page.goto(`/suche?q=${word}&f=1`);
  await expect(own()).toHaveCount(1);

  // Archiv-Ansicht: alle wiederherstellen.
  await page.goto(`${url}/notizen?archiv=1`);
  await expect(page.getByTestId("note-row")).toHaveCount(2);
  await page.getByTestId("select-mode").click();
  await page.getByTestId("select-all").click();
  await expect(page.getByTestId("bulk-move")).toHaveCount(0);
  await page.getByTestId("bulk-archive").click();
  await expect(page.getByTestId("toast")).toContainText("wiederhergestellt");
  await page.goto(`${url}/notizen`);
  await expect(page.getByTestId("note-row")).toHaveCount(3);
});
