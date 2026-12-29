/**
 * Öffentliche Links auf Topic, Datei und Grafik (Issue #158,
 * docs/komponenten/teilen-links.md). Instanzweiter Schalter → @pflicht (läuft
 * allein am Ende; Hinweis beim Anlegen, Bearbeiten und Wiederherstellen, Issues #160 und #162, erst
 * nach dem Teilen und nach dem Widerruf weg): Topic mit Notiz, Datei, Grafik und einer archivierten Notiz
 * teilen → NICHT angemeldet: Liste ohne Archiviertes, Verweis nach innen
 * klickbar, nach außen Text, Fremdes und Archiviertes 404 → später
 * Hinzugefügtes erscheint → Rückfrage beim Verschieben ins geteilte Topic →
 * Datei und Grafik einzeln teilen → Widerrufen → ein Bearbeiter (nicht
 * Verwalter) teilt das Topic, nach Herabstufung zum Leser nicht mehr.
 */
import { expect, test, type Page } from "@playwright/test";

import { createProject, createTopic, expand, inviteUser, loggedInPage, loginAsAdmin, openMoreMenu, pickPlace, setSwitch, uid } from "./support/helpers";

// 1×1-PNG (rot).
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFBQIAX8jx0gAAAABJRU5ErkJggg==", "base64");

async function setSharing(page: Page, on: boolean) {
  await page.goto("/verwaltung");
  await setSwitch(page.getByTestId("public-share-settings"), on);
}

/** Hinweis „öffentlich geteilt“ an allen Formularen des Topics und am Wiederherstellen (Issue #160). */
async function expectNotices(page: Page, topicUrl: string, archivedId: string, shown: boolean) {
  const notice = page.getByTestId("public-topic-notice").filter({ visible: true });
  const check = () => (shown ? expect(notice.first()).toContainText("Dieses Topic ist öffentlich geteilt.") : expect(notice).toHaveCount(0));
  await page.goto(`${topicUrl}/notizen/neu`);
  await expect(page.getByTestId("note-editor")).toBeVisible();
  await check();
  await page.goto(`${topicUrl}/links`);
  await expand(page, "new-bookmark");
  await expect(page.locator("#bookmark-url")).toBeVisible();
  await check();
  await page.goto(`${topicUrl}/dateien`);
  await expect(page.getByTestId("file-dropzone")).toBeVisible();
  await check();
  await page.goto(`${topicUrl}/grafiken`);
  await expand(page, "new-diagram");
  await expect(page.locator("#new-diagram-title")).toBeVisible();
  await check();
  await page.goto(`${topicUrl}/notizen/${archivedId}`);
  await expect(page.getByTestId("archived-entry-notice")).toBeVisible();
  await check();
  await page.goto(`${topicUrl}/notizen?archiv=1`);
  await page.getByTestId("select-mode").click();
  await expect(page.getByTestId("bulk-archive")).toBeVisible();
  await check();
}

/** Hinweis beim Bearbeiten vorhandener Einträge (Issue #162): Notiz, „+ Eintrag“, Link, Grafik, neue Dateiversion. */
async function expectEditNotices(page: Page, at: { note: string; list: string; link: string; diagram: string; file: string }, shown: boolean) {
  const notice = page.getByTestId("public-topic-notice").filter({ visible: true });
  const check = (text = "Änderungen sind für Besucher mit dem Link sichtbar.") => (shown ? expect(notice.first()).toContainText(text) : expect(notice).toHaveCount(0));
  await page.goto(`${at.note}/bearbeiten`);
  await expect(page.getByTestId("note-editor")).toBeVisible();
  await check();
  await page.goto(at.list);
  const entry = page.getByTestId("task-list-add-input");
  await expect(entry).toBeVisible();
  await expect(notice).toHaveCount(0);
  // Erst nach der Hydration kommt mit dem Text auch der Knopf.
  await expect(async () => {
    await entry.fill("Dichtung");
    await expect(page.getByTestId("task-list-add-submit")).toBeVisible({ timeout: 1000 });
  }).toPass();
  await check("Der Eintrag wird für Besucher mit dem Link sichtbar.");
  await page.goto(at.link);
  await expect(page.locator("#edit-bookmark-url")).toBeVisible();
  await check();
  await page.goto(at.diagram);
  await expect(page.getByTestId("mermaid-editor")).toBeVisible();
  await check();
  await page.goto(at.file);
  await expand(page, "file-replace-menu");
  await expect(page.getByTestId("file-replace")).toBeVisible();
  await check();
}

/** Auf der Teilen-Seite einen Link ohne Passwort anlegen; liefert den Pfad. */
async function createLink(page: Page): Promise<string> {
  await expect(page.getByRole("heading", { name: "Öffentlich teilen", level: 1 })).toBeVisible();
  await page.getByRole("button", { name: "Link anlegen" }).click();
  const url = (await page.getByTestId("share-created").getByTestId("share-url").textContent()) ?? "";
  expect(url).toMatch(/\/s\/[A-Za-z0-9_-]{43}$/);
  return new URL(url).pathname;
}

async function shareFromMenu(page: Page, contentUrl: string): Promise<string> {
  await page.goto(contentUrl);
  await openMoreMenu(page);
  await page.getByTestId("public-share-open").click();
  return createLink(page);
}

test("Topic, Datei und Grafik öffentlich teilen @pflicht", async ({ page, browser }) => {
  test.setTimeout(240_000);
  const dialogs: string[] = [];
  page.on("dialog", (d) => {
    dialogs.push(d.message());
    void d.accept();
  });
  await loginAsAdmin(page);
  try {
    await setSharing(page, true);
    const name = `E2E Topic teilen ${uid()}`;
    await createProject(page, name);
    const projectUrl = page.url();
    const projectId = (await page.getByTestId("project-title").getAttribute("data-project-id"))!;
    const headers = { Origin: new URL(projectUrl).origin };
    await createTopic(page, "Heizung");
    await page.getByTestId("topic-list").getByRole("link", { name: "Heizung", exact: true }).click();
    await expect(page.getByTestId("topic-title")).toHaveText("Heizung");
    const topicUrl = page.url();
    // Projekte sind nicht teilbar, Topics unter „Einstellungen“.
    const shareHref = (await page.getByTestId("section-teilen").first().getAttribute("href"))!;
    const topicId = shareHref.split("/").pop()!;

    const createNote = async (title: string, content: string, at: string | null = topicId) =>
      (await (await page.request.post("/api/notizen", { data: { projectId, topicId: at, title, content }, headers })).json()).id as string;
    const upload = await page.request.put(`/api/files?projectId=${projectId}&topicId=${topicId}&name=kessel.png`, { data: PNG, headers: { ...headers, "Content-Type": "image/png" } });
    expect(upload.status()).toBe(201);
    const fileId = (await upload.json()).id as string;
    const outsideId = await createNote("Fremde Notiz", "geheim", null);
    const noteId = await createNote("Planung", `[Zum Kessel](/verweis/datei/${fileId})\n\n[Nach draußen](/verweis/notiz/${outsideId})`);
    const archivedId = await createNote("Alte Planung", "überholt");
    await page.goto(`${topicUrl}/notizen/${archivedId}`);
    await openMoreMenu(page);
    await page.getByTestId("content-more").getByRole("button", { name: "Archivieren" }).click();
    await expect(page.getByRole("button", { name: "Wiederherstellen" }).first()).toBeVisible();
    await page.goto(`${topicUrl}/grafiken`);
    await expand(page, "new-diagram");
    await page.locator("#new-diagram-title").fill("Ablauf");
    await page.getByRole("button", { name: "Grafik anlegen" }).click();
    await expect(page.getByTestId("diagram-heading")).toHaveText("Ablauf");
    const diagramUrl = page.url();
    const listId = await createNote("Einkauf", "- [ ] Filter");
    await page.goto(`${topicUrl}/links`);
    await expand(page, "new-bookmark");
    await page.locator("#bookmark-url").fill("https://example.org/therme");
    await page.getByRole("button", { name: "Link speichern" }).click();
    await page.getByTestId("bookmark-item").getByRole("link", { name: /^Details zu/ }).click();
    await expect(page.getByTestId("bookmark-title")).toBeVisible();
    const editable = { note: `${topicUrl}/notizen/${noteId}`, list: `${topicUrl}/notizen/${listId}`, link: page.url(), diagram: diagramUrl, file: `${topicUrl}/dateien/${fileId}` };

    await expectNotices(page, topicUrl, archivedId, false);
    await expectEditNotices(page, editable, false);
    await page.goto(shareHref);
    await expect(page.getByTestId("share-warning")).toContainText("alles lesen, was in diesem Topic liegt");
    await expect(page.getByTestId("share-warning")).toContainText("was du oder andere später hier ablegen");
    const topicPath = await createLink(page);
    await page.goto(topicUrl);
    await expect(page.getByTestId("public-share-badge")).toContainText("Öffentlich geteilt · bis");
    await expectNotices(page, topicUrl, archivedId, true);
    await expectEditNotices(page, editable, true);
    // Schnellnotiz: erst mit dem geteilten Topic als Ziel; gespeichert wird ohne Rückfrage.
    await page.goto("/");
    const quick = page.getByTestId("quick-note");
    await pickPlace(quick, "Ablegen in", name, null);
    await expect(quick.getByTestId("public-topic-notice")).toHaveCount(0);
    await pickPlace(quick, "Ablegen in", name, "Heizung");
    await expect(quick.getByTestId("public-topic-notice")).toBeVisible();
    const asked = dialogs.length;
    await page.locator("#quick-note-content").fill("Schnell notiert");
    await quick.getByTestId("quick-note-submit").click();
    await expect(quick.getByTestId("quick-note-done")).toBeVisible();
    expect(dialogs.length).toBe(asked);
    await page.goto(`${topicUrl}/notizen/${noteId}`);
    await expect(page.getByTestId("public-share-via-topic")).toBeVisible();

    const anon = await browser.newContext();
    const visitor = await anon.newPage();
    const first = await visitor.goto(topicPath);
    expect(first!.headers()["x-robots-tag"]).toBe("noindex, nofollow");
    expect(first!.headers()["referrer-policy"]).toBe("no-referrer");
    await expect(visitor.getByTestId("public-share-title")).toHaveText("Heizung");
    for (const t of ["Planung", "kessel.png", "Ablauf"]) await expect(visitor.getByRole("link", { name: t, exact: true })).toBeVisible();
    const html = await visitor.content();
    for (const bad of ["Alte Planung", "Fremde Notiz", archivedId, outsideId, projectId, name, "/projekte/"]) expect(html).not.toContain(bad);

    // Notiz im Topic: nach innen klickbar, nach außen nur Text.
    await visitor.getByRole("link", { name: "Planung", exact: true }).click();
    await expect(visitor.getByText("Nach draußen")).toBeVisible();
    await expect(visitor.getByRole("link", { name: "Nach draußen" })).toHaveCount(0);
    await visitor.getByRole("link", { name: "Zum Kessel" }).click();
    await expect.poll(() => visitor.getByTestId("public-share-image").evaluate((el) => (el as HTMLImageElement).naturalWidth)).toBe(1);
    await visitor.getByTestId("public-share-back").click();
    await visitor.getByRole("link", { name: "Ablauf", exact: true }).click();
    await expect(visitor.locator("[data-testid=markdown-mermaid][data-state=ok] img")).toBeVisible({ timeout: 20_000 });
    // Ids raten hilft nicht.
    for (const id of [outsideId, archivedId, "gibtesnicht"]) expect((await anon.request.get(`${topicPath}/eintrag/notiz/${id}`)).status()).toBe(404);

    // Immer der aktuelle Inhalt; das Verschieben hierher fragt nach.
    await createNote("Später dazu", "neu");
    await page.goto(`${projectUrl}/notizen/${outsideId}`);
    await openMoreMenu(page);
    await pickPlace(page.getByTestId("content-more"), "Ziel", name, "Heizung");
    await page.getByTestId("content-more").getByRole("button", { name: "Verschieben", exact: true }).click();
    await expect(page).toHaveURL(`${topicUrl}/notizen/${outsideId}`);
    expect(dialogs.at(-1)).toContain("Der Inhalt wird damit öffentlich");
    await visitor.goto(topicPath);
    await expect(visitor.getByRole("link", { name: "Später dazu" })).toBeVisible();
    await expect(visitor.getByRole("link", { name: "Fremde Notiz" })).toBeVisible();

    // Datei und Grafik einzeln.
    const filePath = await shareFromMenu(page, `${topicUrl}/dateien/${fileId}`);
    await visitor.goto(filePath);
    await expect(visitor.getByTestId("public-share-title")).toHaveText("kessel.png");
    const download = await anon.request.get(`${filePath}/datei/${fileId}?download=1`);
    expect(download.headers()["content-disposition"]).toMatch(/^attachment/);
    expect(download.headers()["x-content-type-options"]).toBe("nosniff");
    expect((await anon.request.get(`${filePath}/eintrag/notiz/${noteId}`)).status()).toBe(404);
    const diagramPath = await shareFromMenu(page, diagramUrl);
    await visitor.goto(diagramPath);
    await expect(visitor.getByTestId("public-share-title")).toHaveText("Ablauf");

    // Widerrufen unter „Freigaben“ schließt auch die Einträge.
    await page.goto("/freigaben");
    const item = page.getByTestId("share-item").filter({ hasText: "Topic: Heizung" }).filter({ hasText: name });
    await item.getByRole("button", { name: "Widerrufen" }).click();
    await expect(item).toHaveCount(0);
    await expectNotices(page, topicUrl, archivedId, false);
    await expectEditNotices(page, editable, false);
    for (const p of [topicPath, `${topicPath}/eintrag/notiz/${noteId}`, `${topicPath}/datei/${fileId}`]) expect((await anon.request.get(p)).status()).toBe(404);

    // Bearbeiter teilen auch das ganze Topic, Leser nicht (und ihr alter Link ruht).
    const email = `teilen-${uid()}@example.test`;
    await inviteUser(page, email);
    const setRole = async (role: string) => {
      await page.goto(`${projectUrl}/mitglieder`);
      const select = page.getByLabel("Nutzer");
      if ((await select.count()) > 0) await select.selectOption({ label: email });
      else await page.getByLabel("E-Mail-Adresse").fill(email);
      await page.getByLabel("Rolle", { exact: true }).selectOption(role);
      await page.getByRole("button", { name: "Hinzufügen" }).click();
      await expect(page.getByTestId(`member-${email}`)).toBeVisible();
    };
    await setRole("EDITOR");
    const editor = await loggedInPage(browser, email);
    await editor.goto(topicUrl);
    await expect(editor.getByTestId("section-mitglieder")).toHaveCount(0);
    await editor.getByTestId("section-teilen").click();
    const editorPath = await createLink(editor);
    expect((await anon.request.get(editorPath)).status()).toBe(200);
    await page.getByTestId(`member-${email}`).getByRole("button", { name: "Entfernen" }).click();
    await expect(page.getByTestId(`member-${email}`)).toHaveCount(0);
    await setRole("VIEWER");
    await editor.goto(shareHref);
    await expect(editor.getByTestId("share-not-allowed")).toBeVisible();
    await expect(editor.getByTestId("share-create-form")).toHaveCount(0);
    expect((await anon.request.get(editorPath)).status()).toBe(404);
    await editor.context().close();
    await anon.close();
  } finally {
    await setSharing(page, false);
  }
});
