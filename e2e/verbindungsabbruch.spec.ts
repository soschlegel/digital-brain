/**
 * Verbindungsabbruch bei Server Actions (docs/komponenten/aufgaben.md,
 * components/connection.ts): Meldung an Ort und Stelle statt Fehlerseite,
 * nichts Getipptes geht verloren, der zweite Versuch klappt; ging nur die
 * Antwort verloren, zeigt die Seite kurz darauf den gespeicherten Stand.
 */
import { expect, test, type Page } from "@playwright/test";

import { createProject, expand, loginAsAdmin, uid } from "./support/helpers";

const slugOf = (url: string) => new URL(url).pathname.split("/")[2];

function task(page: Page, text: string) {
  return page.getByTestId("task-item").filter({ has: page.getByTestId("task-text").getByText(text, { exact: true }) });
}

/** Server Actions abreißen lassen: vor dem Server oder erst nach dem Speichern. Rückgabe stellt die Verbindung wieder her. */
async function cutActions(page: Page, when: "vorher" | "nachher" = "vorher", delayMs = 0) {
  await page.route("**/*", async (route) => {
    const req = route.request();
    if (req.method() !== "POST" || !req.headers()["next-action"]) return route.fallback();
    if (when === "nachher") await route.fetch();
    if (delayMs) await new Promise((r) => setTimeout(r, delayMs));
    await route.abort("connectionreset");
  });
  return () => page.unrouteAll({ behavior: "wait" });
}

async function addTask(page: Page, text: string) {
  await page.locator("#task-text").fill(text);
  await page.getByRole("button", { name: "Aufgabe anlegen" }).click();
}

const live = (page: Page) => expect(page.getByTestId("realtime-status").first()).toHaveAttribute("data-status", "open");

test("Abhaken, Rückgängig und „+ Aufgabe“ ohne Verbindung: Meldung statt Fehlerseite", async ({ page }) => {
  await loginAsAdmin(page);
  await createProject(page, `E2E Abbruch ${uid()}`);
  await page.goto(`/projekte/${slugOf(page.url())}/aufgaben`);
  await live(page);

  await expand(page, "new-task");
  let restore = await cutActions(page);
  await addTask(page, "Milch holen");
  await expect(page.getByTestId("task-quick-add").getByRole("alert")).toContainText("Keine Verbindung");
  await expect(page.locator("#task-text")).toHaveValue("Milch holen");
  await restore();
  await page.getByRole("button", { name: "Aufgabe anlegen" }).click();
  await expect(task(page, "Milch holen")).toHaveCount(1);
  await expect(page.locator("#task-text")).toHaveValue("");

  const row = task(page, "Milch holen");
  const box = row.getByTestId("task-checkbox");
  restore = await cutActions(page);
  await box.click();
  await expect(row.getByRole("alert")).toHaveText("Keine Verbindung – nicht gespeichert. Bitte erneut versuchen.");
  await expect(box).not.toBeChecked();
  await expect(page.getByTestId("error-view")).toHaveCount(0);
  await restore();
  await box.click();
  await expect(row).toHaveCount(0);

  restore = await cutActions(page);
  await page.getByTestId("toast-action").click();
  await expect(page.getByTestId("toast")).toContainText("nicht rückgängig gemacht");
  await restore();
  await page.getByTestId("toast-action").click();
  await expect(row).toHaveCount(1);

  // Gespeichert, nur die Antwort kam nicht an: Das Live-Ereignis bringt den Stand.
  restore = await cutActions(page, "nachher");
  await box.click();
  await expect(row).toHaveCount(0);
  await expect(page.getByTestId("error-view")).toHaveCount(0);
  await restore();
});

test("„+ Eintrag“: Mehrere Einträge ohne Verbindung bleiben alle erhalten", async ({ page }) => {
  await loginAsAdmin(page);
  await createProject(page, `E2E Abbruch Liste ${uid()}`);
  const slug = slugOf(page.url());
  await page.goto(`/projekte/${slug}/aufgaben`);
  await expand(page, "new-task");
  await addTask(page, "Brot");
  await task(page, "Brot").getByRole("link", { name: "Aufgaben", exact: true }).click();
  await expect(page.getByTestId("note-title")).toContainText("Aufgaben");

  const field = page.getByTestId("task-list-add-input");
  // Verzögert, damit alle drei abgeschickt sind, bevor der erste scheitert.
  const restore = await cutActions(page, "vorher", 1000);
  for (const t of ["Eier", "Butter", "Käse"]) {
    await field.fill(t);
    await field.press("Enter");
  }
  const failed = page.getByTestId("task-list-add-failed");
  await expect(failed.getByRole("listitem")).toHaveCount(2);
  await expect(field).toHaveValue("Eier");
  await expect(page.getByTestId("task-list-add-error")).toContainText("Keine Verbindung");
  await restore();

  await failed.getByRole("button", { name: "„Butter“ erneut hinzufügen" }).click();
  await failed.getByRole("button", { name: "„Käse“ verwerfen" }).click();
  await field.press("Enter");
  await expect(page.getByTestId("task-checkbox")).toHaveCount(3);
  await expect(failed).toHaveCount(0);
  await expect(field).toHaveValue("");
});
