import { readFile } from "node:fs/promises";

import { expect, test, type Locator, type Page } from "@playwright/test";

import { acceptDialogs, createProject, createTopic, inviteUser, loggedInPage, loginAsAdmin, pickPlace, uid } from "./support/helpers";

/** Transfer-Seite öffnen und warten, bis der Echtzeitkanal steht. */
async function openTransfer(page: Page) {
  await page.goto("/transfer");
  await expect(page.getByTestId("realtime-status")).toHaveAttribute("data-state", "open");
}

function item(page: Page, text: string): Locator {
  return page.getByTestId("drop-item").filter({ hasText: text });
}

test("Transfer zwischen zwei Geräten desselben Nutzers; anderer Nutzer sieht nichts", async ({ browser, page: adminPage }) => {
  const id = uid();
  const email = `transfer-${id}@example.test`;
  const otherEmail = `transfer-anders-${id}@example.test`;
  await loginAsAdmin(adminPage);
  await inviteUser(adminPage, email);
  await inviteUser(adminPage, otherEmail);

  const a = await loggedInPage(browser, email);
  const b = await loggedInPage(browser, email);
  const other = await loggedInPage(browser, otherEmail);
  acceptDialogs(a);
  await openTransfer(a);
  await openTransfer(b);
  await openTransfer(other);
  await expect(a.getByTestId("drop-empty")).toBeVisible();

  // 1. Text in A → erscheint in B ohne Neuladen, hervorgehoben, Link sicher klickbar.
  const text = `Hallo von A ${id} https://example.org/pfad <b>kein html</b>`;
  await a.getByTestId("transfer-text").fill(text);
  await a.getByRole("button", { name: "Text ablegen" }).click();
  await expect(item(a, `Hallo von A ${id}`)).toBeVisible();
  const textInB = item(b, `Hallo von A ${id}`);
  await expect(textInB).toBeVisible();
  await expect(textInB).toHaveAttribute("data-new", "true");
  const link = textInB.getByRole("link", { name: "https://example.org/pfad" });
  await expect(link).toHaveAttribute("href", "https://example.org/pfad");
  await expect(link).toHaveAttribute("rel", "noopener noreferrer");
  await expect(textInB.locator("b")).toHaveCount(0);
  await expect(textInB.getByTestId("drop-text")).toContainText("<b>kein html</b>");
  // Herkunftsgerät grob aus dem User-Agent
  await expect(textInB).toContainText("Chrome");

  // Kopieren in B
  await b.context().grantPermissions(["clipboard-read", "clipboard-write"]);
  await textInB.getByRole("button", { name: "Kopieren" }).click();
  await expect(textInB.getByRole("status")).toHaveText("Kopiert.");
  expect(await b.evaluate(() => navigator.clipboard.readText())).toBe(text);

  // Herausziehen (Text): dragstart liefert text/plain
  const draggedText = await textInB.getByTestId("drop-drag-handle").evaluate((el) => {
    const dt = new DataTransfer();
    el.dispatchEvent(new DragEvent("dragstart", { dataTransfer: dt, bubbles: true }));
    return dt.getData("text/plain");
  });
  expect(draggedText).toBe(text);

  // 2. Datei per Drag & Drop in A → in B herunterladen, Inhalt identisch.
  const fileName = `bericht-${id}.txt`;
  const fileContent = `Inhalt ${id}\nzweite Zeile äöü`;
  const dataTransfer = await a.evaluateHandle(
    ([name, content]) => {
      const dt = new DataTransfer();
      dt.items.add(new File([content], name, { type: "text/plain" }));
      return dt;
    },
    [fileName, fileContent] as const,
  );
  await a.getByTestId("transfer-dropzone").dispatchEvent("drop", { dataTransfer });
  await expect(a.getByTestId("transfer-uploads").locator("li[data-state=done]")).toHaveCount(1);
  const fileInB = item(b, fileName);
  await expect(fileInB).toBeVisible();
  const [download] = await Promise.all([b.waitForEvent("download"), fileInB.getByTestId("drop-download").click()]);
  expect(download.suggestedFilename()).toBe(fileName);
  expect(await readFile((await download.path())!, "utf8")).toBe(fileContent);

  // Herausziehen (Datei): Chromium-DownloadURL "mime:name:url"
  const downloadUrl = await fileInB.getByTestId("drop-drag-handle").evaluate((el) => {
    const dt = new DataTransfer();
    el.dispatchEvent(new DragEvent("dragstart", { dataTransfer: dt, bubbles: true }));
    return dt.getData("DownloadURL");
  });
  expect(downloadUrl).toMatch(new RegExp(`^text/plain:${fileName}:http://localhost:\\d+/api/drops/[^/]+/content\\?download=1$`));
  const res = await b.request.get(downloadUrl.split(`${fileName}:`)[1]);
  expect(res.headers()["content-disposition"]).toContain("attachment");
  expect(res.headers()["x-content-type-options"]).toBe("nosniff");
  expect(await res.text()).toBe(fileContent);

  // Einfügen aus der Zwischenablage (außerhalb des Textfelds) → Text-Eintrag
  await a.evaluate((t) => {
    const dt = new DataTransfer();
    dt.setData("text/plain", t);
    document.body.dispatchEvent(new ClipboardEvent("paste", { clipboardData: dt, bubbles: true, cancelable: true }));
  }, `Eingefügt ${id}`);
  await expect(item(b, `Eingefügt ${id}`)).toBeVisible();

  // 3. In B löschen → verschwindet in A.
  await item(b, `Eingefügt ${id}`).getByRole("button", { name: "Löschen" }).click();
  await expect(item(b, `Eingefügt ${id}`)).toHaveCount(0);
  await expect(item(a, `Eingefügt ${id}`)).toHaveCount(0);

  // 4. Anderer Nutzer sieht nichts — weder in der Liste noch per Adresse.
  await expect(other.getByTestId("drop-empty")).toBeVisible();
  const fileId = await fileInB.getAttribute("data-drop-id");
  expect((await other.request.get(`/api/drops/${fileId}/content`)).status()).toBe(404);
  expect((await other.request.delete(`/api/drops/${fileId}`, { headers: { Origin: new URL(other.url()).origin } })).status()).toBe(404);
  await other.reload();
  await expect(other.getByTestId("drop-empty")).toBeVisible();

  // 5. Übernahme in ein Topic: Text als Notiz, Datei als Datei.
  const project = `E2E Transfer ${id}`;
  await createProject(a, project);
  await createTopic(a, "Eingang");
  await openTransfer(a);
  const textInA = item(a, `Hallo von A ${id}`);
  await textInA.getByRole("button", { name: "In Projekt übernehmen" }).click();
  const form = textInA.getByTestId("drop-import-form");
  await pickPlace(form, "Ziel", project, "Eingang");
  await form.getByLabel("Titel (optional)").fill(`Notiz aus Transfer ${id}`);
  await form.getByLabel("danach aus Transfer entfernen").check();
  await form.getByRole("button", { name: "Übernehmen" }).click();
  const notice = a.getByTestId("drop-import-done");
  await expect(notice).toContainText("Übernommen als Notiz");
  const noteHref = await notice.getByRole("link", { name: "Öffnen" }).getAttribute("href");
  // Mit „danach entfernen“ verschwindet der Eintrag überall.
  await expect(item(b, `Hallo von A ${id}`)).toHaveCount(0);
  await expect(item(a, `Hallo von A ${id}`)).toHaveCount(0);

  const fileInA = item(a, fileName);
  await fileInA.getByRole("button", { name: "In Projekt übernehmen" }).click();
  await pickPlace(fileInA, "Ziel", project, "Eingang");
  await fileInA.getByTestId("drop-import-form").getByRole("button", { name: "Übernehmen" }).click();
  await expect(notice).toContainText("Übernommen als Datei");
  // Ohne „danach entfernen“ bleibt der Eintrag.
  await expect(fileInA).toBeVisible();

  // Eine reine Adresse wird ein Link statt einer Notiz.
  const address = `https://example.org/transfer-${id}`;
  await a.getByTestId("transfer-text").fill(address);
  await a.getByRole("button", { name: "Text ablegen" }).click();
  const linkInA = item(a, address);
  await linkInA.getByRole("button", { name: "In Projekt übernehmen" }).click();
  await expect(linkInA.getByLabel("als Link")).toBeChecked();
  await pickPlace(linkInA, "Ziel", project, "Eingang");
  await linkInA.getByTestId("drop-import-form").getByRole("button", { name: "Übernehmen" }).click();
  await expect(notice).toContainText("Übernommen als Link");
  await expect(notice.getByRole("link", { name: "Öffnen" })).toHaveAttribute("href", /\/links\//);

  await a.goto(noteHref!);
  await expect(a.getByTestId("note-title")).toHaveText(`Notiz aus Transfer ${id}`);
  await expect(a.getByTestId("markdown")).toContainText(`Hallo von A ${id}`);
  expect(noteHref).toMatch(/\/topics\/[^/]+\/notizen\//);
  await a.goto(noteHref!.replace(/\/notizen\/.*$/, "/dateien"));
  await expect(a.getByTestId(`file-row-${fileName}`)).toBeVisible();

  // Alle löschen in A → B leer.
  await openTransfer(a);
  await a.getByRole("button", { name: "Alle löschen" }).click();
  await expect(a.getByTestId("drop-empty")).toBeVisible();
  await expect(b.getByTestId("drop-empty")).toBeVisible();

  for (const p of [a, b, other]) await p.context().close();
});

test("Transfer: Upload über die Dateiauswahl zeigt Fortschritt, fremder Origin wird abgelehnt", async ({ browser, page: adminPage }) => {
  const id = uid();
  const email = `transfer-auswahl-${id}@example.test`;
  await loginAsAdmin(adminPage);
  await inviteUser(adminPage, email);
  const page = await loggedInPage(browser, email);
  await openTransfer(page);
  await page.getByTestId("transfer-file-input").setInputFiles([
    { name: "eins.bin", mimeType: "application/octet-stream", buffer: Buffer.alloc(300_000, 1) },
    { name: "seite.html", mimeType: "text/html", buffer: Buffer.from("<script>alert(1)</script>") },
  ]);
  await expect(page.getByTestId("transfer-uploads").locator("li[data-state=done]")).toHaveCount(2);
  await expect(item(page, "eins.bin")).toBeVisible();
  const htmlId = await item(page, "seite.html").getAttribute("data-drop-id");
  const res = await page.request.get(`/api/drops/${htmlId}/content`);
  expect(res.headers()["content-type"]).toBe("text/plain; charset=utf-8");
  expect(res.headers()["x-content-type-options"]).toBe("nosniff");

  const evil = await page.request.post("/api/drops", { data: { text: "x" }, headers: { Origin: "https://evil.example" } });
  expect(evil.status()).toBe(403);
  await page.context().close();
});
