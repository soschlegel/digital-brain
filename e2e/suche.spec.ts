import { expect, test, type Page } from "@playwright/test";

import { fillNote } from "./support/editor";
import { createProject, inviteUser, loggedInPage, loginAsAdmin, uid } from "./support/helpers";

async function searchFor(page: Page, query: string, projectName?: string) {
  await page.goto("/suche");
  await page.getByRole("searchbox", { name: "Suchanfrage" }).fill(query);
  if (projectName) await page.getByLabel("Projekt").selectOption({ label: projectName });
  await page.getByRole("button", { name: "Suchen" }).click();
}

test("Suche findet Notiz- und Dateiinhalt nach Bedeutung; Nutzer ohne Recht findet nichts", async ({ page, browser }) => {
  test.setTimeout(180_000);
  await loginAsAdmin(page);
  const project = `E2E Suche ${uid()}`;
  await createProject(page, project);
  const projectUrl = page.url();

  // Notiz
  await page.goto(`${projectUrl}/notizen/neu`);
  await page.getByLabel("Titel").fill("Fütterung der Katze");
  await fillNote(page, "Unsere Katze Minka bekommt jeden Morgen um sieben Uhr Trockenfutter und frisches Wasser.");
  await page.getByRole("button", { name: "Anlegen" }).click();
  await expect(page.getByTestId("note-title")).toHaveText("Fütterung der Katze");

  // Datei
  await page.goto(`${projectUrl}/dateien`);
  await page.getByTestId("file-dropzone").locator("input[type=file]").setInputFiles({
    name: "haustechnik.txt",
    mimeType: "text/plain",
    buffer: Buffer.from("Die Heizung im Keller wird jedes Jahr im Oktober vom Techniker gewartet und entlüftet."),
  });
  await expect(page.getByTestId("file-row-haustechnik.txt")).toBeVisible();

  // Warten, bis beides indexiert ist (Seiten laden sich selbst neu)
  await expect(page.getByTestId("index-status").first()).toHaveAttribute("data-state", "INDEXED", { timeout: 90_000 });
  await page.goto(`${projectUrl}/notizen`);
  await expect(page.getByTestId("index-status").first()).toHaveAttribute("data-state", "INDEXED", { timeout: 90_000 });

  // Sinngemäße Fragen (andere Wörter als im Text)
  await searchFor(page, "Wann bekommt das Haustier sein Essen?", project);
  const first = page.getByTestId("search-hit").first();
  await expect(first.getByRole("link")).toHaveText("Fütterung der Katze");
  await expect(first).toContainText("Trockenfutter");

  await searchFor(page, "Wann kommt der Handwerker zur Wartung der Heizungsanlage?", project);
  await expect(page.getByTestId("search-hit").first().getByRole("link")).toHaveText("haustechnik.txt");
  // Sprung zur Quelle
  await page.getByTestId("search-hit").first().getByRole("link").click();
  await expect(page.getByTestId("file-title")).toHaveText("haustechnik.txt");

  // Filter Quellart: nur Notizen
  await page.goto(`/suche?q=${encodeURIComponent("Heizung Wartung")}&typ=NOTE`);
  await expect(page.getByTestId("search-hit").getByRole("link", { name: "haustechnik.txt" })).toHaveCount(0);

  // API mit Sitzung
  const api = await page.request.get(`/api/search?q=${encodeURIComponent("Futter für die Katze")}&limit=5`);
  expect(api.status()).toBe(200);
  const body = (await api.json()) as { hits: Array<{ title: string; sourceType: string; href: string }> };
  expect(body.hits.some((h) => h.title === "Fütterung der Katze" && h.sourceType === "NOTE")).toBe(true);
  // Völlig unpassende Fragen liefern nichts statt beliebiger nächster
  // Nachbarn (Ähnlichkeitsschwelle, lib/rag/search.ts).
  for (const q of ["Wer ist der Präsident von Brasilien?", "Börsenkurs der Telekom-Aktie"]) {
    await searchFor(page, q, project);
    await expect(page.getByTestId("search-empty")).toBeVisible();
  }

  const anonymous = await browser.newContext();
  expect((await anonymous.request.get("/api/search?q=Katze")).status()).toBe(401);
  await anonymous.close();

  // Zweiter Nutzer ohne Recht: keine Treffer, auch nicht über die API
  const email = `sucher-${uid()}@example.test`;
  await inviteUser(page, email);
  const other = await loggedInPage(browser, email);
  await searchFor(other, "Wann bekommt das Haustier sein Essen?");
  await expect(other.getByTestId("search-empty")).toBeVisible();
  const otherApi = await other.request.get(`/api/search?q=${encodeURIComponent("Katze Minka Trockenfutter")}`);
  expect(((await otherApi.json()) as { hits: unknown[] }).hits).toEqual([]);
});
