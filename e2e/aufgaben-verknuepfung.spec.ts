/**
 * Verknüpfte Projekte an Aufgaben
 * (docs/komponenten/aufgaben.md#verknüpfte-projekte): Aufgabe mit einem
 * privaten Projekt und einem Topic verknüpfen, Rückverweis auf beiden
 * Übersichten, entfernen; eine zweite Person ohne Leserecht am Ziel sieht nur
 * „nicht freigegeben“; verschwundene Zeile → Verknüpfungen in der Notiz.
 * Live: Das offene Fenster des Ziels zieht nach, und wer dort mitliest, die
 * Aufgabe aber nicht lesen darf, bekommt kein einziges Ereignis.
 */
import { expect, test, type Page } from "@playwright/test";

import { withDb } from "./support/db";
import { fillNote } from "./support/editor";
import { createProject, createTopic, inviteUser, loggedInPage, loginAsAdmin, pickPlace, uid } from "./support/helpers";

async function link(page: Page, project: string, topic?: string) {
  const form = page.getByTestId("place-link-form");
  await pickPlace(form, "Projekt oder Topic", project, topic);
  await form.getByRole("button", { name: "Verknüpfen" }).click();
}

test("Aufgabe mit Projekt und Topic verknüpfen, Rückverweis, nicht freigegeben, entfernen, verwaist", async ({ page, browser }) => {
  await loginAsAdmin(page);
  const id = uid();
  const [ideas, shed, base] = [`E2E Ideen ${id}`, `E2E Gartenhaus ${id}`, `Fundament ${id}`];
  await createProject(page, shed);
  const shedUrl = page.url();
  await createTopic(page, base);
  await withDb((c) => c.query(`UPDATE "Project" SET "isPrivate" = true WHERE name = $1`, [shed]));
  await createProject(page, ideas);
  const ideasUrl = page.url();
  await page.goto(`${ideasUrl}/notizen/neu`);
  await page.getByLabel("Titel").fill("Einfälle");
  await fillNote(page, `- [ ] Gartenhaus bauen ${id}\n`);
  await page.getByRole("button", { name: "Anlegen" }).click();
  await expect(page.getByTestId("note-title")).toContainText("Einfälle");
  const noteUrl = page.url();
  await page.getByTestId("note-task-detail-link").click();
  await expect(page.getByTestId("place-links-empty")).toBeVisible();
  const taskUrl = page.url();

  await expect(page.getByTestId("place-link-add")).toBeDisabled();
  await link(page, shed);
  await expect(page.getByTestId("place-link")).toHaveText([new RegExp(shed)]);
  await link(page, shed, base);
  await expect(page.getByTestId("place-link")).toHaveCount(2);

  // Rückverweis am Projekt und am Topic, von dort zurück zur Aufgabe.
  await page.getByTestId("place-link").getByRole("link", { name: shed, exact: true }).click();
  await expect(page).toHaveURL(shedUrl);
  await expect(page.getByTestId("linked-tasks")).toContainText(`Gartenhaus bauen ${id}`);
  await page.getByTestId("topic-list").getByRole("link", { name: base }).click();
  await page.getByTestId("linked-tasks").getByTestId("task-detail-link").click();
  await expect(page).toHaveURL(taskUrl);
  // Kein Rückverweis, wo nichts verknüpft ist.
  await page.goto(ideasUrl);
  await expect(page.getByTestId("place-tasks")).toBeVisible();
  await expect(page.getByTestId("linked-tasks")).toHaveCount(0);

  // Wer das private Projekt nicht lesen darf, erfährt nur, dass es Verknüpfungen gibt.
  const email = `leser-${id}@example.test`;
  await inviteUser(page, email);
  await page.goto(`${ideasUrl}/mitglieder`);
  await page.locator("#add-member-user").selectOption({ label: email });
  await page.locator("#add-member-role").selectOption("EDITOR");
  await page.getByRole("button", { name: "Hinzufügen" }).click();
  await expect(page.getByTestId(`member-${email}`)).toBeVisible();
  const reader = await loggedInPage(browser, email);
  const html = await (await reader.goto(taskUrl))!.text();
  await expect(reader.getByTestId("place-link-hidden")).toHaveText(["nicht freigegeben", "nicht freigegeben"]);
  await expect(reader.getByTestId("place-link")).toHaveCount(0);
  await expect(reader.getByTestId("place-unlink")).toHaveCount(0);
  const shedId = await withDb(async (c) => (await c.query(`SELECT id FROM "Project" WHERE name = $1`, [shed])).rows[0].id as string);
  for (const secret of [shed, base, shedId, new URL(shedUrl).pathname]) expect(html).not.toContain(secret);
  await reader.context().close();

  // Entfernen.
  await page.goto(taskUrl);
  await page.getByRole("button", { name: `Verknüpfung mit ${shed} › ${base} entfernen` }).click();
  await expect(page.getByTestId("place-link")).toHaveCount(1);
  await expect(page.getByRole("heading", { name: "Verknüpfte Projekte" })).toBeFocused();

  // Zeile ganz neu geschrieben: Die Verknüpfung wartet in der Notiz und lässt sich zuordnen.
  await page.goto(`${noteUrl}/bearbeiten`);
  await fillNote(page, "- [ ] Protokoll der Sitzung abtippen\n");
  await page.getByRole("button", { name: "Speichern", exact: true }).click();
  await expect.poll(async () => withDb(async (c) => (await c.query(`SELECT "taskId" FROM "TaskPlaceLink" WHERE "taskText" = $1`, [`Gartenhaus bauen ${id}`])).rows[0]?.taskId)).toBeNull();
  await page.goto(noteUrl);
  const orphan = page.getByTestId("orphan-place-link");
  await expect(orphan).toContainText(shed);
  await orphan.getByLabel("Aufgabe in dieser Notiz").selectOption({ label: "Protokoll der Sitzung abtippen" });
  await orphan.getByRole("button", { name: "Zuordnen" }).click();
  await expect(page.getByTestId("orphan-place-links")).toHaveCount(0);
  await page.getByTestId("note-task-detail-link").click();
  await expect(page.getByTestId("place-link")).toHaveCount(1);
});

test("offenes Zielprojekt zieht live nach; ohne Leserecht an der Aufgabe kommt kein Ereignis an", async ({ page, browser }) => {
  await loginAsAdmin(page);
  const id = uid();
  const [ideas, shed] = [`E2E Quelle ${id}`, `E2E Ziel ${id}`];
  await createProject(page, shed);
  const shedUrl = page.url();
  const email = `mitleser-${id}@example.test`;
  await inviteUser(page, email);
  await page.goto(`${shedUrl}/mitglieder`);
  await page.locator("#add-member-user").selectOption({ label: email });
  await page.locator("#add-member-role").selectOption("VIEWER");
  await page.getByRole("button", { name: "Hinzufügen" }).click();
  await expect(page.getByTestId(`member-${email}`)).toBeVisible();
  await createProject(page, ideas);
  await page.goto(`${page.url()}/notizen/neu`);
  await page.getByLabel("Titel").fill("Einfälle");
  await fillNote(page, `- [ ] Gartenhaus bauen ${id}\n`);
  await page.getByRole("button", { name: "Anlegen" }).click();
  await page.getByTestId("note-task-detail-link").click();
  await expect(page.getByTestId("place-links-empty")).toBeVisible();

  const live = (p: Page) => expect(p.getByTestId("realtime-status").first()).toHaveAttribute("data-status", "open", { timeout: 10_000 });
  const target = await page.context().newPage();
  await target.goto(shedUrl);
  await live(target);
  await expect(target.getByTestId("linked-tasks")).toHaveCount(0);
  const reader = await loggedInPage(browser, email);
  const frames: string[] = [];
  reader.on("websocket", (ws) => ws.on("framereceived", (f) => frames.push(String(f.payload))));
  await reader.goto(shedUrl);
  await live(reader);

  await link(page, shed);
  const row = target.getByTestId("linked-tasks").getByText(`Gartenhaus bauen ${id}`);
  await expect(row).toBeVisible();
  await page.getByRole("checkbox").first().click();
  await expect(target.getByTestId("linked-tasks").getByRole("checkbox")).toBeChecked();
  await page.getByRole("button", { name: `Verknüpfung mit ${shed} entfernen` }).click();
  await expect(target.getByTestId("linked-tasks")).toHaveCount(0);

  await expect(reader.getByTestId("linked-tasks")).toHaveCount(0);
  // Genau eine Begrüßung: Die Verbindung stand durchgehend. Früher kam gelegentlich eine zweite, nämlich die der
  // Startseite, deren Verbindung erst nach der Anmeldung aufging; darauf wartet loggedInPage jetzt (#142).
  expect(frames.filter((f) => f.includes('"hello"'))).toHaveLength(1);
  expect(frames.filter((f) => f.includes('"event"'))).toEqual([]);
  await reader.context().close();
});
