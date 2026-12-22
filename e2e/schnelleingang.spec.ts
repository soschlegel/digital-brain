/**
 * Schnelleingang (docs/komponenten/schnelleingang.md) im Handy-Profil:
 * fester Eingang in den Einstellungen, „Neu“ → Text → „Sichern“ (zwei
 * Tipps), „Wofür?“, Meldung mit „Öffnen“ und „Rückgängig“, ausnahmsweise
 * anderer Ort; Teilen direkt in den Eingang (vom Browser ausgelöst:
 * `Sec-Fetch-Site: none`) mit „Woanders ablegen“, fremd ausgelöst wie
 * bisher mit Bestätigung; Eingang im archivierten Projekt → Hinweis und
 * Ortswahl wie bisher.
 *
 * Sprachnotiz (`@pflicht`, schaltet die Transkription der Instanz ein):
 * Chromium mit Schein-Mikrofon, Aufnahme → Datei im Eingang → Schein-
 * Transkription → Notiz mit dem Text.
 *
 * Eigene Nutzer — ein Eingang des Admins würde andere Specs verändern.
 */
import { devices, expect, request as apiRequest, test, type Page } from "@playwright/test";

import { acceptDialogs, createProject, createTopic, devLogin, HOME_URL, inviteUser, loginAsAdmin, openSettings, pickPlace, uid } from "./support/helpers";

const pixel = devices["Pixel 7"];
test.use({
  viewport: { width: 390, height: 844 },
  userAgent: pixel.userAgent,
  deviceScaleFactor: pixel.deviceScaleFactor,
  isMobile: true,
  hasTouch: true,
  permissions: ["microphone"],
  launchOptions: { args: ["--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream"] },
});

const BASE = `http://localhost:${process.env.E2E_PORT ?? 3200}`;

async function newUser(page: Page, prefix: string): Promise<string> {
  const email = `${prefix}-${uid()}@example.test`;
  await loginAsAdmin(page);
  await inviteUser(page, email);
  await page.context().clearCookies();
  await devLogin(page, email);
  await expect(page).toHaveURL(HOME_URL);
  return email;
}

/** Projekt mit Topic „Braindump“ anlegen und als Eingang setzen. */
async function setupInbox(page: Page, project: string): Promise<string> {
  await createProject(page, project);
  const url = page.url();
  await createTopic(page, "Braindump");
  await createTopic(page, "Später");
  await page.goto("/einstellungen/eingang");
  await expect(page.getByTestId("capture-current")).toContainText("Kein fester Eingang");
  await pickPlace(page, "Ort", project, "Braindump");
  await page.getByRole("button", { name: "Als Eingang speichern" }).tap();
  await expect(page.getByTestId("capture-current")).toContainText(`${project} › Braindump`);
  return url;
}

function shareForm(fields: Record<string, string>): FormData {
  const form = new FormData();
  for (const [k, v] of Object.entries(fields)) form.append(k, v);
  return form;
}

test("Schnelleingang: Eingang, zwei Tipps, Wofür, Rückgängig, anderer Ort, Teilen direkt und Rückfall", async ({ page }) => {
  acceptDialogs(page);
  await newUser(page, "eingang");
  const project = `Eingang ${uid()}`;
  const projectUrl = await setupInbox(page, project);
  // Ohne Transkription kein Mikrofon — mit Hinweis in den Einstellungen.
  await expect(page.getByTestId("capture-voice-missing")).toBeVisible();

  // „Neu“ (Tipp 1) → Text → „Sichern“ (Tipp 2)
  await page.goto("/");
  await page.getByRole("link", { name: "Neu", exact: true }).tap();
  const form = page.getByTestId("quick-note");
  const text = form.locator("#quick-note-content");
  await expect(text).toBeFocused();
  await expect(form.getByTestId("quick-note-inbox")).toContainText(`${project} › Braindump`);
  // Untere Leiste: „Neu“ ist markiert, nicht „Übersicht“.
  await expect(page.getByTestId("bottom-nav-new")).toHaveAttribute("aria-current", "page");
  await expect(page.getByTestId("bottom-nav").getByRole("link", { name: "Übersicht" })).not.toHaveAttribute("aria-current", "page");
  // „Wofür?“ bleibt als sichtbare Beschriftung im Feld (zugänglicher Name eindeutig).
  await expect(form.getByLabel("Wofür? (optional)")).toBeVisible();
  await expect(form.getByLabel("Titel")).toHaveCount(0);
  await expect(form.getByTestId("voice-start")).toHaveCount(0);
  await text.fill("Fahrradkeller aufräumen\nmit den Kindern");
  await form.getByTestId("quick-note-wofuer").fill("Wochenende");
  await form.getByRole("button", { name: "Sichern" }).tap();
  const toast = page.getByTestId("toast");
  await expect(toast).toContainText(`Gesichert in „${project} › Braindump“`);
  await expect(text).toHaveValue("");
  await expect(form.getByTestId("quick-note-wofuer")).toHaveValue("");

  // Öffnen: Titel aus dem Text, „Wofür“ als erste Zeile
  await toast.getByTestId("toast-link").tap();
  await expect(page.getByRole("heading", { name: "Fahrradkeller aufräumen" })).toBeVisible();
  await expect(page.getByText("Wofür: Wochenende")).toBeVisible();

  // Rückgängig löscht genau das eben Gesicherte
  await page.goto("/?schnellnotiz=1");
  await form.locator("#quick-note-content").fill("Gleich wieder weg");
  await form.getByRole("button", { name: "Sichern" }).tap();
  await expect(toast).toContainText("Gesichert in");
  await toast.getByTestId("toast-action").tap();
  await expect(toast).toContainText("Rückgängig gemacht.");
  await page.reload();
  await expect(page.getByTestId("recent-item").filter({ hasText: "Gleich wieder weg" })).toHaveCount(0);

  // Ausnahmsweise woanders: „ändern“ → Ortswahl
  await form.locator("#quick-note-content").fill("Notiz für später");
  await form.getByTestId("quick-note-inbox-change").tap();
  await pickPlace(form, "Ablegen in", project, "Später");
  await form.getByRole("button", { name: "Sichern" }).tap();
  await expect(toast).toContainText(`Gesichert in „${project} › Später“`);

  // Teilen, vom Browser ausgelöst: direkt in den Eingang, ohne Zwischenseite
  const r1 = await page.request.post("/api/teilen", { multipart: shareForm({ title: "", text: "Geteilter Gedanke", url: "" }), headers: { "sec-fetch-site": "none" }, maxRedirects: 0 });
  expect(r1.headers().location).toMatch(/^\/teilen\/gesichert\?e=n%3A/);
  await page.goto(r1.headers().location);
  await expect(page.getByTestId("share-saved-place")).toContainText(`Gesichert in „${project} › Braindump“`);
  // Woanders ablegen → verschoben
  await page.getByTestId("share-saved-move").locator("summary").tap();
  await pickPlace(page, "Verschieben nach", project, "Später");
  await page.getByRole("button", { name: "Hierhin verschieben" }).tap();
  await expect(page.getByTestId("share-saved-place")).toContainText(`Jetzt in „${project} › Später“`);

  // Adresse → Link mit sprechendem Titel
  const r2 = await page.request.post("/api/teilen", {
    multipart: shareForm({ title: "Reddit", text: "https://www.reddit.com/r/Kochen/comments/1abc2de/sauerteig_tipps/?share_id=x", url: "" }),
    headers: { "sec-fetch-site": "none" },
    maxRedirects: 0,
  });
  await page.goto(r2.headers().location);
  await expect(page.getByTestId("share-saved-items")).toContainText("r/Kochen");

  // Fremd ausgelöst (cross-site) oder ohne Kopfzeile: wie bisher erst nach Bestätigung
  const r3 = await page.request.post("/api/teilen", { multipart: shareForm({ title: "", text: "Bitte bestätigen", url: "" }), headers: { "sec-fetch-site": "cross-site" }, maxRedirects: 0 });
  expect(r3.headers().location).toMatch(/^\/teilen\/[0-9a-f]{32}$/);
  await page.goto(r3.headers().location);
  await expect(page.getByTestId("share-confirm")).toBeVisible();

  // Ohne Sitzung: nichts gespeichert, auch nicht direkt
  const anon = await apiRequest.newContext({ baseURL: BASE });
  const r0 = await anon.post("/api/teilen", { multipart: shareForm({ title: "", text: "anonym", url: "" }), headers: { "sec-fetch-site": "none" }, maxRedirects: 0 });
  expect(r0.headers().location).toMatch(/^\/login\?callbackUrl=/);
  await anon.dispose();

  // Projekt archiviert → Eingang gilt nicht, Ortswahl wie bisher, Teilen mit Bestätigung
  await page.goto(projectUrl);
  await openSettings(page, "Profil");
  await page.getByTestId("project-archive").getByRole("button", { name: "Archivieren" }).click();
  // Am Handy steht das erste Etikett „Archiviert“ in der geschlossenen Schublade — der Zustand der Karte ist eindeutig.
  await expect(page.getByTestId("project-archive").getByRole("button", { name: "Wiederherstellen" })).toBeVisible();
  await page.goto("/einstellungen/eingang");
  await expect(page.getByTestId("capture-unavailable")).toContainText("archiviert");
  await page.goto("/");
  await expect(page.getByTestId("quick-note-inbox")).toHaveCount(0);
  const r4 = await page.request.post("/api/teilen", { multipart: shareForm({ title: "", text: "nach Archiv", url: "" }), headers: { "sec-fetch-site": "none" }, maxRedirects: 0 });
  expect(r4.headers().location).toMatch(/^\/teilen\/[0-9a-f]{32}$/);
});

test("Sprachnotiz: Aufnahme → Datei im Eingang → Transkription → Notiz @pflicht", async ({ page }) => {
  test.setTimeout(180_000);
  // Transkription auf dem Server einschalten (Schein-Programme und -Modellspeicher wie e2e/transkription.spec.ts).
  await loginAsAdmin(page);
  await page.goto("/verwaltung");
  const box = page.getByTestId("transcription-settings");
  await box.getByTestId("transcription-enabled").check();
  await box.getByTestId("transcription-model").selectOption("tiny");
  await box.getByRole("button", { name: "Speichern" }).click();
  await expect(box.getByRole("status")).toContainText("Gespeichert");
  const tiny = box.getByTestId("transcription-model-tiny");
  if ((await tiny.getByTestId("transcription-model-state").textContent())?.trim() !== "geladen") {
    await tiny.getByRole("button", { name: "Modell laden" }).click();
    await expect(tiny.getByTestId("transcription-model-state")).toHaveText("geladen", { timeout: 30_000 });
  }
  await page.context().clearCookies();

  try {
    await newUser(page, "sprache");
    const project = `Sprache ${uid()}`;
    await setupInbox(page, project);
    await expect(page.getByTestId("capture-voice")).toContainText("Mikrofonknopf");

    // Verknüpfung „Sprachnotiz“: nimmt gleich auf; Abbrechen verwirft
    await page.goto("/?schnellnotiz=1&sprache=1");
    await expect(page.getByTestId("voice-recording")).toBeVisible();
    await page.getByTestId("voice-cancel").tap();
    await expect(page.getByTestId("voice-start")).toBeVisible();

    // Mikrofon (Tipp 1) → Stopp (Tipp 2)
    await page.getByTestId("quick-note-wofuer").fill("Einkauf");
    await page.getByTestId("voice-start").tap();
    await expect(page.getByTestId("voice-elapsed")).toHaveText(/0:0[2-9]/, { timeout: 10_000 });
    await page.getByTestId("voice-stop").tap();
    await expect(page.getByTestId("toast")).toContainText(`Sprachnotiz gesichert in „${project} › Braindump“ — der Text folgt gleich`, { timeout: 20_000 });

    // Notiz entsteht im Hintergrund
    await expect
      .poll(
        async () => {
          await page.goto("/");
          return page.getByTestId("recent-item").filter({ hasText: "Willkommen" }).count();
        },
        { timeout: 90_000, intervals: [2000] },
      )
      .toBeGreaterThan(0);
    await page.getByTestId("recent-item").filter({ hasText: "Willkommen" }).first().getByRole("link").first().tap();
    await expect(page.getByText("Wofür: Einkauf")).toBeVisible();
    await expect(page.locator("em").filter({ hasText: /Sprachnotiz:/ })).toBeVisible();
    // Der Verweis auf die Aufnahme trägt kein Datum, also kein Terminvorschlag.
    await expect(page.getByTestId("date-suggestion-title")).toHaveCount(0);
  } finally {
    await page.context().clearCookies();
    await loginAsAdmin(page);
    await page.goto("/verwaltung");
    const b = page.getByTestId("transcription-settings");
    await b.getByTestId("transcription-enabled").uncheck();
    await b.getByRole("button", { name: "Speichern" }).click();
    await expect(b.getByRole("status")).toContainText("Gespeichert");
  }
});
