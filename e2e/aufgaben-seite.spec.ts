/**
 * Sammelseite „Aufgaben“ (docs/komponenten/aufgaben.md#sammelseite): Punkt
 * in der Seitenleiste und Link von der Übersicht; Filter in der Adresse
 * (Projekt, Topic, Status, Fälligkeit, Gruppierung) samt Zurück-Knopf;
 * abhaken ändert die Notiz; Konflikt wird gemeldet; archiviertes Projekt
 * erst nach „Einbeziehen“ bzw. gewählt und dann gesperrt; Lesende sehen
 * gesperrt, Fremde nichts; Mobilprofil.
 *
 * Die E2E-Datenbank teilen sich alle Specs: Prüfungen über alle Projekte
 * hinweg nur mit eindeutigen Texten, sonst mit gewähltem Projekt.
 */
import { devices, expect, test, type Page } from "@playwright/test";

import { withDb } from "./support/db";
import { fillNote } from "./support/editor";
import { createProject, createTopic, inviteUser, loggedInPage, loginAsAdmin, uid } from "./support/helpers";

async function newNote(page: Page, base: string, title: string, content: string): Promise<string> {
  await page.goto(`${base}/notizen/neu`);
  await page.getByLabel("Titel").fill(title);
  await fillNote(page, content);
  await page.getByRole("button", { name: "Anlegen" }).click();
  await expect(page.getByTestId("note-title")).toHaveText(title);
  return page.url();
}

function task(page: Page, text: string) {
  return page.getByTestId("task-item").filter({ has: page.getByTestId("task-text").getByText(text, { exact: true }) });
}

const slugOf = (url: string) => new URL(url).pathname.split("/")[2];

test("Seite Aufgaben: Filter in der Adresse, zurück, abhaken, Konflikt, Archiv, Rechte", async ({ page, browser }) => {
  test.setTimeout(180_000);
  await loginAsAdmin(page);
  const id = uid();

  await createProject(page, `E2E Sammel A ${id}`);
  const aUrl = page.url();
  const a = slugOf(aUrl);
  await createTopic(page, "Keller");
  await createProject(page, `E2E Sammel B ${id}`);
  const bUrl = page.url();
  const b = slugOf(bUrl);
  const noteA = await newNote(page, aUrl, "Liste A", `- [ ] Milch ${id}\n- [ ] Rechnung ${id}\n- [x] Brot ${id}\n- [ ] Konflikt ${id}`);
  await newNote(page, `${aUrl}/topics/keller`, "Keller", `- [ ] Aufräumen ${id}`);
  await newNote(page, bUrl, "Liste B", `- [ ] Archivsache ${id}`);
  // Überfällig (Zeit vergeht im Test nicht); über alle Projekte hinweg prüfen wir nur Überfälliges — davon gibt es wenig.
  await withDb((c) => c.query(`UPDATE "Task" SET "dueDate" = '2020-01-01' WHERE "text" = ANY($1)`, [[`Rechnung ${id}`, `Archivsache ${id}`]]));

  // Erreichbar über die Seitenleiste und von der Übersicht
  await page.goto("/");
  await page.getByTestId("overview-all-tasks").click();
  await expect(page).toHaveURL(/\/aufgaben$/);
  await page.goto("/");
  await page.getByRole("navigation", { name: "Hauptnavigation", exact: true }).getByRole("link", { name: "Aufgaben", exact: true }).click();
  await expect(page).toHaveURL(/\/aufgaben$/);
  await expect(page.getByRole("heading", { level: 1, name: "Aufgaben" })).toBeVisible();
  // Über alle Projekte: Überfälliges zuerst in eigener Gruppe
  await expect(page.getByTestId("tasks-group-overdue")).toContainText(`Rechnung ${id}`);
  await expect(page.getByTestId("tasks-group-overdue")).toContainText(`Archivsache ${id}`);

  // Projekt wählen → Adresse, nur dessen Aufgaben (samt Topic)
  await page.getByTestId("filter-project").selectOption(a);
  await expect(page).toHaveURL(new RegExp(`/aufgaben\\?projekt=${a}$`));
  await expect(page.getByTestId("task-item")).toHaveCount(4);
  await expect(task(page, `Archivsache ${id}`)).toHaveCount(0);
  await expect(task(page, `Aufräumen ${id}`).getByTestId("task-note-link")).toHaveText(`E2E Sammel A ${id} › Keller · Keller`);

  // Topic wählen, dann Zurück-Knopf
  await page.getByTestId("filter-topic").selectOption("keller");
  await expect(page).toHaveURL(new RegExp(`projekt=${a}&topic=keller$`));
  await expect(page.getByTestId("task-item")).toHaveCount(1);
  await page.goBack();
  await expect(page).toHaveURL(new RegExp(`/aufgaben\\?projekt=${a}$`));
  await expect(page.getByTestId("task-item")).toHaveCount(4);
  await expect(page.getByTestId("filter-topic")).toHaveValue("");

  // Status, Fälligkeit, Gruppierung als teilbare Adresse
  await page.getByTestId("filter-status").getByRole("link", { name: "Erledigt" }).click();
  await expect(page).toHaveURL(new RegExp(`projekt=${a}&status=erledigt$`));
  await expect(page.getByTestId("task-item")).toHaveText([new RegExp(`Brot ${id}`)]);
  await page.goto(`/aufgaben?projekt=${a}&faellig=ueberfaellig`);
  await expect(page.getByTestId("filter-due")).toHaveValue("overdue");
  await expect(page.getByTestId("task-item")).toHaveCount(1);
  await expect(task(page, `Rechnung ${id}`).getByTestId("task-due")).toContainText("überfällig");
  await page.goto(`/aufgaben?projekt=${a}&faellig=heute`);
  await expect(page.getByTestId("tasks-empty")).toContainText("Keine Aufgaben passen");
  await page.getByTestId("tasks-reset").click();
  await expect(page).toHaveURL(/\/aufgaben$/);
  await page.goto(`/aufgaben?projekt=${a}&gruppe=projekt`);
  await expect(page.getByTestId("tasks-group-project")).toHaveCount(1);
  await expect(page.getByTestId("tasks-group-project").getByRole("heading")).toContainText(`E2E Sammel A ${id}`);

  // Abhaken in der Liste → Zeile in der Notiz
  await page.goto(`/aufgaben?projekt=${a}`);
  await task(page, `Milch ${id}`).getByTestId("task-checkbox").check();
  await expect(task(page, `Milch ${id}`)).toHaveCount(0);
  const noteId = noteA.split("/").pop()!;
  const content = async () => withDb(async (c) => (await c.query<{ content: string }>(`SELECT content FROM "Note" WHERE id = $1`, [noteId])).rows[0].content);
  expect(await content()).toContain(`- [x] Milch ${id}`);

  // Konflikt: Zeile in der Notiz inzwischen geändert (ohne die Liste neu zu laden)
  await withDb((c) => c.query(`UPDATE "Note" SET content = replace(content, $1, $2) WHERE id = $3`, [`- [ ] Konflikt ${id}`, `- [ ] ganz anders ${id}`, noteId]));
  await task(page, `Konflikt ${id}`).getByTestId("task-checkbox").check();
  await expect(task(page, `Konflikt ${id}`).getByTestId("task-error")).toContainText("inzwischen");
  expect(await content()).toContain(`- [ ] ganz anders ${id}`);

  // Archiviertes Projekt: zuerst weggelassen, „Einbeziehen“ bzw. gewählt → lesbar, gesperrt
  await withDb((c) => c.query(`UPDATE "Project" SET "archivedAt" = now() WHERE slug = $1`, [b]));
  await page.goto("/aufgaben?faellig=ueberfaellig");
  // („Rechnung“ ist nach dem Abhaken nicht mehr überfällig: Speichern gleicht die Fälligkeit aus dem Text neu ab.)
  await expect(page.getByTestId("tasks-summary").or(page.getByTestId("tasks-empty"))).toBeVisible();
  await expect(task(page, `Archivsache ${id}`)).toHaveCount(0);
  await page.getByTestId("filter-quiet").click();
  await expect(page).toHaveURL(/\/aufgaben\?faellig=ueberfaellig&alle-projekte=1$/);
  await expect(task(page, `Archivsache ${id}`)).toHaveCount(1);
  await page.goto(`/aufgaben?projekt=${b}`);
  const archived = task(page, `Archivsache ${id}`);
  await expect(archived.getByTestId("task-checkbox")).toBeDisabled();
  await expect(archived.getByTestId("task-lock")).toHaveText("Archiviert – nur lesen");

  // Lesende sehen gesperrt, Fremde nichts
  const viewerEmail = `lesen-${id}@example.test`;
  const strangerEmail = `fremd-${id}@example.test`;
  await inviteUser(page, viewerEmail);
  await inviteUser(page, strangerEmail);
  await page.goto(`${aUrl}/mitglieder`);
  await page.locator("#add-member-user").selectOption({ label: viewerEmail });
  await page.locator("#add-member-role").selectOption("VIEWER");
  await page.getByRole("button", { name: "Hinzufügen" }).click();
  await expect(page.getByTestId(`member-${viewerEmail}`)).toBeVisible();
  const viewer = await loggedInPage(browser, viewerEmail);
  await viewer.goto(`/aufgaben?projekt=${a}`);
  await expect(task(viewer, `Rechnung ${id}`).getByTestId("task-checkbox")).toBeDisabled();
  await expect(task(viewer, `Rechnung ${id}`).getByTestId("task-lock")).toHaveText("Nur Leserecht");
  await viewer.context().close();
  const stranger = await loggedInPage(browser, strangerEmail);
  await stranger.goto(`/aufgaben?projekt=${a}`);
  await expect(stranger.getByTestId("tasks-unknown-place")).toBeVisible();
  await expect(stranger.getByText(`Rechnung ${id}`)).toHaveCount(0);
  await stranger.goto("/aufgaben");
  await expect(stranger.getByText(`Rechnung ${id}`)).toHaveCount(0);
  await expect(stranger.getByTestId("tasks-empty")).toContainText("- [ ] Milch kaufen");
  await stranger.context().close();
});

test.describe("Mobil", () => {
  const pixel = devices["Pixel 7"];
  test.use({ viewport: { width: 360, height: 740 }, userAgent: pixel.userAgent, deviceScaleFactor: pixel.deviceScaleFactor, isMobile: true, hasTouch: true });

  test("in der unteren Leiste, Filter eingeklappt, abhaken mit Rückgängig, kein waagerechtes Scrollen", async ({ page }) => {
    await loginAsAdmin(page);
    const id = uid();
    await createProject(page, `E2E Sammel mobil ${id}`);
    const url = page.url();
    await newNote(page, url, "Liste mit einem sehr langen Titel, der am Handy umbrechen muss", `- [ ] Ein sehr langer Aufgabentext ohne Ende damit er umbrechen muss ${id}\n- [ ] Kurz ${id}`);

    await page.goto("/");
    const bar = page.getByTestId("bottom-nav");
    // Drei Punkte plus „Neu“, „Aufgaben“ direkt unten. „Übersicht“ kann den Zähler überfälliger Aufgaben tragen.
    await expect(bar.getByRole("link")).toHaveText([/Übersicht$/, "Aufgaben", "Neu", "Notizen"]);
    await bar.getByRole("link", { name: "Aufgaben", exact: true }).tap();
    await expect(page).toHaveURL(/\/aufgaben$/);

    // Filter eingeklappt hinter „Filter“; aktive Filter stehen als Zahl am Knopf.
    await expect(page.getByTestId("filter-project")).toBeHidden();
    await page.getByTestId("tasks-filter-toggle").tap();
    await page.getByTestId("filter-project").selectOption(slugOf(url));
    await expect(page.getByTestId("tasks-filter-toggle")).toContainText("1");
    await expect(page.getByTestId("task-item")).toHaveCount(2);
    const m = await page.evaluate(() => ({ sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth }));
    expect(m.sw).toBeLessThanOrEqual(m.cw);
    const link = page.getByTestId("filter-status").getByRole("link", { name: "Erledigt" });
    expect((await link.boundingBox())!.height).toBeGreaterThanOrEqual(44);
    await page.screenshot({ path: test.info().outputPath("aufgaben-seite-mobil.png"), fullPage: true });
    // Kästchen mit 44 px Trefferfläche; Abhaken zeigt „Erledigt · Rückgängig“.
    const target = (await task(page, `Kurz ${id}`).getByTestId("task-checkbox-target").boundingBox())!;
    expect(target.width).toBeGreaterThanOrEqual(44);
    expect(target.height).toBeGreaterThanOrEqual(44);
    await task(page, `Kurz ${id}`).getByTestId("task-checkbox").tap();
    await expect(page.getByTestId("task-item")).toHaveCount(1);
    await expect(page.getByTestId("toast")).toContainText(`Erledigt · Kurz ${id}`);
    await page.getByTestId("toast").getByTestId("toast-action").tap();
    await expect(page.getByTestId("task-item")).toHaveCount(2);
    await expect(page.getByTestId("toast")).toHaveCount(0);
    // Tipp auf den Zeilentext hakt am Handy ebenfalls ab.
    await task(page, `Kurz ${id}`).getByTestId("task-text").tap();
    await expect(page.getByTestId("task-item")).toHaveCount(1);
  });
});
