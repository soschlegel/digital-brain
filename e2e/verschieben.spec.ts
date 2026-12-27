/**
 * Inhalte in ein anderes Projekt verschieben (docs/komponenten/projekte-
 * topics.md, „Verschieben“): Notiz mit Aufgabe nach Projekt B/Topic —
 * Rückfrage nennt, wer danach sieht, und die zurückbleibenden Verweise;
 * Ankunft am neuen Ort, Aufgabe im Reiter des Ziels, Suche findet sie dort.
 * Nutzer ohne Recht am Ziel sieht das Ziel nicht. Datei als zweiter Fall.
 */
import { expect, test, type Page } from "@playwright/test";

import { fillNote } from "./support/editor";
import { createProject, createTopic, inviteUser, loggedInPage, loginAsAdmin, openMoreMenu, pickPlace, uid } from "./support/helpers";

/** Nimmt die nächste Rückfrage an und liefert ihren Text. */
function nextDialog(page: Page): Promise<string> {
  return new Promise((resolve) => {
    page.once("dialog", (d) => {
      resolve(d.message());
      void d.accept();
    });
  });
}

test("Notiz mit Aufgabe in ein anderes Projekt verschieben; Nutzer ohne Recht am Ziel sieht es nicht", async ({ page, browser }) => {
  test.setTimeout(180_000);
  await loginAsAdmin(page);
  const id = uid();
  const nameA = `E2E Umzug A ${id}`;
  const nameB = `E2E Umzug B ${id}`;
  const userEmail = `umzug-${id}@example.test`;
  await inviteUser(page, userEmail);

  await createProject(page, nameB);
  const urlB = page.url();
  await createTopic(page, "Ziel");
  await createProject(page, nameA);
  const urlA = page.url();
  await createTopic(page, "Archiv");

  // Datei in A, auf die die Notiz verweist (bleibt beim Verschieben in A).
  await page.goto(`${urlA}/dateien`);
  await page.getByTestId("file-dropzone").locator("input[type=file]:not([capture])").setInputFiles({ name: "liste.txt", mimeType: "text/plain", buffer: Buffer.from("Inventar") });
  await expect(page.getByTestId("file-row-liste.txt")).toBeVisible();
  const fileId = (await page.getByTestId("file-row-liste.txt").getByRole("link").first().getAttribute("href"))!.split("/").pop()!;

  await page.goto(`${urlA}/notizen/neu`);
  await page.getByLabel("Titel").fill(`Umzugsplan ${id}`);
  await fillNote(page, `- [ ] Kisten packen ${id}\n\nDie Umzugskisten stehen im Keller neben dem Fahrradständer. [Liste](/verweis/datei/${fileId})`);
  await page.getByRole("button", { name: "Anlegen" }).click();
  await expect(page.getByTestId("note-title")).toHaveText(`Umzugsplan ${id}`);

  // Ortswahl: aktuelles Projekt zuerst (ohne den aktuellen Ort); Projektwechsel mit Rückfrage.
  await openMoreMenu(page);
  await page.getByTestId("move-note-target-button").click();
  await expect(page.getByTestId("move-note-target-tree").getByTestId("picker-project").first()).toHaveAttribute("data-name", nameA);
  await page.keyboard.press("Escape");
  await pickPlace(page, "Ziel", nameB, "Ziel");
  const question = nextDialog(page);
  await page.getByRole("button", { name: "Verschieben" }).click();
  const text = await question;
  expect(text).toContain(`die Mitglieder von „${nameB}“, nicht mehr die von „${nameA}“`);
  expect(text).toContain(`verweist auf 1 Inhalt in „${nameA}“`);

  // Landet auf der Notiz am neuen Ort.
  await expect(page).toHaveURL(new RegExp(`${urlB.replace(/^https?:\/\/[^/]+/, "")}/topics/ziel/notizen/[a-z0-9]+$`));
  await expect(page.getByTestId("note-title")).toHaveText(`Umzugsplan ${id}`);

  // Aufgabe im Reiter Aufgaben des Ziels, nicht mehr in A.
  await page.goto(`${urlB}/topics/ziel/aufgaben`);
  await expect(page.getByTestId("task-text").getByText(`Kisten packen ${id}`, { exact: true })).toBeVisible();
  await page.goto(`${urlA}/aufgaben`);
  await expect(page.getByTestId("task-text").getByText(`Kisten packen ${id}`, { exact: true })).toHaveCount(0);

  // Suche findet sie im Zielprojekt (nach der Neuindizierung).
  await page.goto(`${urlB}/topics/ziel/notizen`);
  await expect(page.getByTestId("index-status").first()).toHaveAttribute("data-state", "INDEXED", { timeout: 90_000 });
  await page.goto("/suche");
  await page.getByRole("searchbox", { name: "Suchanfrage" }).fill("Umzugskisten Keller Fahrradständer");
  await pickPlace(page, "Ort", nameB);
  await page.getByRole("button", { name: "Suchen" }).click();
  await expect(page.getByTestId("search-hit").first().getByTestId("search-hit-title")).toHaveText(`Umzugsplan ${id}`);

  // Nutzer: EDITOR nur in A → B steht nicht in der Auswahl.
  await page.goto(`${urlA}/mitglieder`);
  await page.locator("#add-member-user").selectOption({ label: userEmail });
  await page.locator("#add-member-role").selectOption("EDITOR");
  await page.getByRole("button", { name: "Hinzufügen" }).click();
  await expect(page.getByTestId(`member-${userEmail}`)).toBeVisible();
  const other = await loggedInPage(browser, userEmail);
  await other.goto(`${urlA}/notizen/neu`);
  await other.getByLabel("Titel").fill(`Eigene ${id}`);
  await fillNote(other, "Nur hier.");
  await other.getByRole("button", { name: "Anlegen" }).click();
  await expect(other.getByTestId("note-title")).toHaveText(`Eigene ${id}`);
  await openMoreMenu(other);
  // Nur Orte mit Schreibrecht: B fehlt, in A nur das Topic.
  await other.getByTestId("move-note-target-button").click();
  await other.getByTestId("move-note-target-search").fill(id);
  await expect(other.getByTestId("move-note-target-tree").getByTestId("picker-place")).toHaveCount(1);
  await expect(other.getByTestId("move-note-target-tree").getByTestId("picker-place")).toHaveAttribute("data-label", `${nameA} › Archiv`);
  await other.context().close();
});

test("Notiz über „Mehr“ verschieben nimmt ihr eingebettetes Bild mit", async ({ page }) => {
  await loginAsAdmin(page);
  const id = uid();
  await createProject(page, `E2E Anhang ${id}`);
  const url = page.url();
  await createTopic(page, "Ziel");
  const folder = `dateien?ordner=${encodeURIComponent("Notizen-Anhänge")}`;
  await page.goto(`${url}/${folder}`);
  const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");
  await page.getByTestId("file-dropzone").locator("input[type=file]:not([capture])").setInputFiles({ name: "bild.png", mimeType: "image/png", buffer: png });
  const row = page.getByTestId("file-row-bild.png");
  await expect(row).toBeVisible();
  const fileId = (await row.getByRole("link").first().getAttribute("href"))!.split("/").pop()!;
  await page.goto(`${url}/notizen/neu`);
  await page.getByLabel("Titel").fill(`Mit Bild ${id}`);
  await fillNote(page, `![bild](/api/files/${fileId}/content)`);
  await page.getByRole("button", { name: "Anlegen" }).click();
  await expect(page.getByTestId("note-title")).toHaveText(`Mit Bild ${id}`);

  await openMoreMenu(page);
  await expect(page.getByTestId("move-attachments-hint")).toContainText("wandert mit");
  await pickPlace(page, "Ziel", `E2E Anhang ${id}`, "Ziel");
  await page.getByRole("button", { name: "Verschieben" }).click();
  await expect(page).toHaveURL(/\/topics\/ziel\/notizen\/[a-z0-9]+$/);
  await page.goto(`${url}/topics/ziel/${folder}`);
  await expect(page.getByTestId("file-row-bild.png")).toBeVisible();
  await page.goto(`${url}/${folder}`);
  await expect(page.getByTestId("file-row-bild.png")).toHaveCount(0);
});

test("Bleibt ein Anhang zurück, steht das nach dem Verschieben über der Notiz", async ({ page }) => {
  await loginAsAdmin(page);
  const id = uid();
  await createProject(page, `E2E Bleibt ${id}`);
  const url = page.url();
  await createTopic(page, "Ziel");
  const folder = `dateien?ordner=${encodeURIComponent("Notizen-Anhänge")}`;
  const upload = async (base: string) => {
    await page.goto(`${base}/${folder}`);
    await page.getByTestId("file-dropzone").locator("input[type=file]:not([capture])").setInputFiles({ name: "bild.txt", mimeType: "text/plain", buffer: Buffer.from(base) });
    const row = page.getByTestId("file-row-bild.txt");
    await expect(row).toBeVisible();
    return (await row.getByRole("link").first().getAttribute("href"))!.split("/").pop()!;
  };
  await upload(`${url}/topics/ziel`);
  const fileId = await upload(url);
  await page.goto(`${url}/notizen/neu`);
  await page.getByLabel("Titel").fill(`Mit Anhang ${id}`);
  await fillNote(page, `[bild](/api/files/${fileId}/content)`);
  await page.getByRole("button", { name: "Anlegen" }).click();
  await openMoreMenu(page);
  await pickPlace(page, "Ziel", `E2E Bleibt ${id}`, "Ziel");
  await page.getByRole("button", { name: "Verschieben" }).click();
  const notice = page.getByTestId("left-attachments");
  await expect(notice).toContainText("bild.txt — Am neuen Ort gibt es schon eine Datei mit diesem Namen.");
  await expect(notice.getByRole("link", { name: "bild.txt" })).toHaveAttribute("href", new RegExp(`/dateien/${fileId}$`));
  await notice.getByRole("link", { name: "Schließen" }).click();
  await expect(notice).toHaveCount(0);
  await expect(page).toHaveURL(/\/topics\/ziel\/notizen\/[a-z0-9]+$/);
});

test("Datei in ein anderes Projekt verschieben", async ({ page }) => {
  await loginAsAdmin(page);
  const id = uid();
  const nameA = `E2E Dateiumzug A ${id}`;
  const nameB = `E2E Dateiumzug B ${id}`;
  await createProject(page, nameB);
  const urlB = page.url();
  await createProject(page, nameA);
  const urlA = page.url();
  await page.goto(`${urlA}/dateien`);
  await page.getByTestId("file-dropzone").locator("input[type=file]:not([capture])").setInputFiles({ name: "vertrag.txt", mimeType: "text/plain", buffer: Buffer.from("Vertrag") });
  await page.getByTestId("file-row-vertrag.txt").getByRole("link").first().click();
  await expect(page.getByTestId("file-title")).toHaveText("vertrag.txt");

  await openMoreMenu(page);
  await pickPlace(page, "Ort", nameB);
  const question = nextDialog(page);
  await page.getByRole("button", { name: "Verschieben" }).click();
  expect(await question).toContain(`Datei „vertrag.txt“ nach „${nameB}“ verschieben?`);
  await expect(page).toHaveURL(new RegExp(`${urlB.replace(/^https?:\/\/[^/]+/, "")}/dateien/[a-z0-9]+$`));
  await expect(page.getByTestId("file-title")).toHaveText("vertrag.txt");
  await page.goto(`${urlA}/dateien`);
  await expect(page.getByTestId("file-row-vertrag.txt")).toHaveCount(0);
});
