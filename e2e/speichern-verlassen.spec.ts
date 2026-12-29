/**
 * Verlassen während des Speicherns (docs/komponenten/oberflaeche.md#rückfrage-beim-verlassen,
 * #170): Schalter, Auswahl und Kästchen zeigen den neuen Stand sofort — wer
 * vor der Antwort neu lädt oder den Tab schließt, bekommt die Rückfrage des
 * Browsers, danach nie. Dazu die abgelehnte Auswahl: springt zurück und
 * meldet sich. Eigene, frische Person je Test.
 */
import { expect, test, type Page } from "@playwright/test";

import { createProject, freshUser, openProjectId, uid } from "./support/helpers";

/** Hält alle Server Actions der Seite an, bis die zurückgegebene Funktion sie loslässt. */
async function holdActions(page: Page) {
  let release!: () => void;
  const released = new Promise<void>((r) => (release = r));
  await page.route("**/*", async (route) => {
    const req = route.request();
    if (req.method() !== "POST" || !req.headers()["next-action"]) return route.fallback();
    await released;
    // Seite inzwischen weg: nichts mehr weiterzugeben.
    await route.fallback().catch(() => undefined);
  });
  return release;
}

/** Rückfragen sammeln; `beforeunload` ablehnen heißt „auf der Seite bleiben“. */
function collectDialogs(page: Page): string[] {
  const seen: string[] = [];
  page.on("dialog", (d) => {
    seen.push(d.type());
    void d.dismiss();
  });
  return seen;
}

/**
 * Neu laden und die Rückfrage ablehnen. Nicht `page.reload()`: Es wartet auf
 * eine Navigation, die nach dem Ablehnen nie kommt.
 */
async function reloadAndStay(page: Page, dialogs: string[]) {
  await page.evaluate(() => void setTimeout(() => location.reload()));
  await expect.poll(() => dialogs).toEqual(["beforeunload"]);
  dialogs.length = 0;
}

test("Schalter, Auswahl und Kästchen: Rückfrage nur, solange gespeichert wird", async ({ page, browser }) => {
  test.setTimeout(120_000);
  const { user } = await freshUser(page, browser, "verlassen");
  const dialogs = collectDialogs(user);
  await createProject(user, `E2E Verlassen ${uid()}`);
  const projectId = await openProjectId(user);
  const note = await user.request.post("/api/notizen", {
    data: { projectId, topicId: null, title: "Einkauf", content: "- [ ] Milch" },
    headers: { Origin: new URL(user.url()).origin },
  });
  const noteUrl = `/verweis/notiz/${(await note.json()).id}`;

  await user.goto("/einstellungen/darstellung");
  const toggle = user.getByTestId("switch-aehnliches");
  await expect(toggle).toHaveAttribute("aria-checked", "true");
  let release = await holdActions(user);
  await toggle.click();
  await expect(toggle).toHaveAttribute("aria-checked", "false");
  await reloadAndStay(user, dialogs);
  release();
  await expect(toggle).not.toHaveAttribute("aria-busy", "true");
  await user.reload();
  await expect(toggle).toHaveAttribute("aria-checked", "false");
  expect(dialogs).toEqual([]);

  const calm = user.getByRole("radio", { name: "Ruhig" });
  release = await holdActions(user);
  await calm.check();
  await reloadAndStay(user, dialogs);
  release();
  await expect(user.getByTestId("start-view-form").getByRole("button", { name: "Speichern" })).toBeEnabled();
  await user.reload();
  await expect(calm).toBeChecked();
  expect(dialogs).toEqual([]);

  await user.goto(noteUrl);
  const box = user.getByTestId("task-checkbox");
  release = await holdActions(user);
  await box.click();
  await expect(box).toBeChecked();
  // Tab schließen: dieselbe Rückfrage; abgelehnt bleibt er offen.
  await user.close({ runBeforeUnload: true });
  await expect.poll(() => dialogs).toEqual(["beforeunload"]);
  dialogs.length = 0;
  release();
  await expect(box).toBeEnabled();
  await user.reload();
  await expect(box).toBeChecked();
  expect(dialogs).toEqual([]);
  await user.context().close();
});

test("Wechsel innerhalb der App fragt nicht, und die verlassene Seite lässt keine Rückfrage zurück", async ({ page, browser }) => {
  const { user } = await freshUser(page, browser, "wechsel");
  const dialogs = collectDialogs(user);
  await user.goto("/einstellungen/darstellung");
  const release = await holdActions(user);
  await user.getByTestId("switch-aehnliches").click();
  await expect(user.getByTestId("switch-aehnliches")).toHaveAttribute("aria-busy", "true");
  await user.getByRole("navigation", { name: "Hauptnavigation", exact: true }).getByRole("link", { name: "Notizen" }).click();
  // Der Wechsel wartet auf das Speichern (React hält Übergänge zusammen); deshalb geht dabei nichts verloren.
  release();
  await expect(user).toHaveURL(/\/notizen/);
  await expect(user.getByTestId("switch-aehnliches")).toHaveCount(0);
  await user.reload();
  expect(dialogs).toEqual([]);
  await user.goto("/einstellungen/darstellung");
  await expect(user.getByTestId("switch-aehnliches")).toHaveAttribute("aria-checked", "false");
  await user.context().close();
});

test("Abgelehnte Auswahl springt zurück und meldet sich, ohne Verbindung ebenso", async ({ page, browser }) => {
  const { user } = await freshUser(page, browser, "abgelehnt");
  const dialogs = collectDialogs(user);
  await user.goto("/einstellungen/darstellung");
  const html = user.locator("html");
  const theme = user.getByTestId("theme-form");
  const start = user.getByTestId("start-view-form");

  // Der Wert wird unterwegs verfälscht: Der echte Server lehnt ihn ab.
  await user.route("**/einstellungen/darstellung", async (route) => {
    const body = route.request().postData();
    if (!body || !route.request().headers()["next-action"]) return route.fallback();
    await route.continue({ postData: body.replace(/\bdunkel\b/, "falsch").replace(/\bruhig\b/, "falsch") });
  });
  await theme.getByRole("radio", { name: "Dunkel" }).click();
  await expect(theme.getByRole("alert")).toHaveText("Unbekanntes Farbschema.");
  await expect(theme.getByRole("radio", { name: "Wie das System" })).toBeChecked();
  await expect(html).not.toHaveAttribute("data-theme", /.+/);
  await start.getByRole("radio", { name: "Ruhig" }).click();
  await expect(start.getByRole("alert")).toHaveText("Unbekannte Startansicht.");
  await expect(start.getByRole("radio", { name: "Übersicht (alles)" })).toBeChecked();
  await user.unrouteAll({ behavior: "wait" });

  await user.route("**/einstellungen/darstellung", (route) => (route.request().headers()["next-action"] ? route.abort("connectionreset") : route.fallback()));
  await theme.getByRole("radio", { name: "Dunkel" }).click();
  await expect(theme.getByRole("alert")).toHaveText("Keine Verbindung – nicht gespeichert. Bitte erneut versuchen.");
  await expect(theme.getByRole("radio", { name: "Wie das System" })).toBeChecked();
  await expect(html).not.toHaveAttribute("data-theme", /.+/);
  await user.unrouteAll({ behavior: "wait" });

  // Zweiter Versuch klappt, die Meldung ist weg; nach den Fehlern hängt keine Rückfrage.
  await theme.getByRole("radio", { name: "Dunkel" }).click();
  await expect(html).toHaveAttribute("data-theme", "dunkel");
  await expect(theme.getByRole("button", { name: "Speichern" })).toBeEnabled();
  await expect(theme.getByRole("alert")).toHaveCount(0);
  await user.reload();
  await expect(theme.getByRole("radio", { name: "Dunkel" })).toBeChecked();
  expect(dialogs).toEqual([]);
  await user.context().close();
});
