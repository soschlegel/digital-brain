/**
 * KI-Auswertung mit eigenen LLM-Endpunkten (docs/komponenten/llm.md) gegen
 * den Schein-Server scripts/llm-fake.mjs. Endpunkte sind instanzweit (und
 * ändern die Datenschutzerklärung) → @pflicht, läuft allein.
 *
 * Abläufe: Endpunkte anlegen (lokal und fremd, Schlüssel nur „gesetzt“),
 * Verbindung testen, Datenschutz folgt; einem Projekt zuweisen (Hinweis auf
 * fremden Dienst), Topic auf „keins“; Notiz → Kurzfassung erscheint, im
 * Topic ohne KI nicht (und nichts davon ging an den Endpunkt); Suche mit
 * „Antwort erzeugen“ zeigt gestreamte Antwort mit Quellen und nennt den
 * nicht berücksichtigten Treffer; Endpunkt nicht erreichbar → klare
 * Meldung, Treffer bleiben; ausgeschaltet → Ort zeigt es; Nicht-Admin
 * verwaltet keine Endpunkte; mobil ohne Überlauf.
 */
import { expect, test, type Page } from "@playwright/test";

import { fillNote } from "./support/editor";
import { acceptDialogs, createProject, createTopic, inviteUser, loggedInPage, loginAsAdmin, openSettings, uid } from "./support/helpers";

const FAKE = process.env.LLM_FAKE_URL ?? "";

async function noOverflow(page: Page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true);
}

async function createEndpoint(page: Page, o: { name: string; provider: "OPENAI_COMPATIBLE" | "ANTHROPIC"; url: string; key?: string; external?: boolean }) {
  await page.goto("/verwaltung/ki");
  const box = page.getByTestId("llm-new");
  await box.getByLabel("Name").fill(o.name);
  await box.getByLabel("Schnittstelle").selectOption(o.provider);
  await box.getByLabel("Adresse").fill(o.url);
  await box.getByLabel("Modell", { exact: true }).fill("fake-model");
  if (o.key) await box.getByTestId("llm-api-key").fill(o.key);
  await box.getByLabel(o.external ? /Fremder Dienst/ : /Im eigenen Netz/).check();
  await box.getByRole("button", { name: "Endpunkt anlegen" }).click();
  await expect(box.getByRole("status")).toContainText("KI-Endpunkt angelegt");
  return page.locator(`[data-testid=llm-endpoint][data-name="${o.name}"]`);
}

async function newNote(page: Page, listUrl: string, title: string, text: string) {
  await page.goto(`${listUrl}/notizen/neu`);
  await page.getByLabel("Titel").fill(title);
  await fillNote(page, text);
  await page.getByRole("button", { name: "Anlegen" }).click();
  await expect(page.getByTestId("note-title")).toHaveText(title);
  return page.url();
}

async function fakeLog(): Promise<string> {
  return JSON.stringify(await (await fetch(`${FAKE}/__log`)).json());
}

test("KI-Endpunkte: anlegen, zuweisen, Kurzfassung, Antwort in der Suche, Ausfall, Rechte, mobil @pflicht", async ({ page, browser }) => {
  test.setTimeout(300_000);
  expect(FAKE).toMatch(/^http:\/\/127\.0\.0\.1:\d+$/);
  acceptDialogs(page);
  await loginAsAdmin(page);
  const id = uid();
  const lokal = `E2E Lokal ${id}`;
  const extern = `E2E Extern ${id}`;
  const word = `Quittengelee${id}`;
  const secret = `Topicgeheimnis${id}`;

  try {
    // 1. Endpunkte anlegen und testen
    const lokalCard = await createEndpoint(page, { name: lokal, provider: "OPENAI_COMPATIBLE", url: `${FAKE}/ok/v1` });
    await expect(lokalCard.getByTestId("llm-location")).toHaveText("im eigenen Netz");
    await expect(lokalCard.getByTestId("llm-key-state")).toHaveText("nicht gesetzt");
    await lokalCard.getByRole("button", { name: "Verbindung testen" }).click();
    await expect(lokalCard.getByRole("status")).toContainText("Verbindung in Ordnung");
    await expect(lokalCard.getByTestId("llm-status")).toContainText("erreichbar");

    const externCard = await createEndpoint(page, { name: extern, provider: "ANTHROPIC", url: `${FAKE}/ok`, key: "sk-e2e-geheim", external: true });
    await expect(externCard.getByTestId("llm-location")).toHaveText("fremder Dienst");
    await expect(externCard.getByTestId("llm-key-state")).toHaveText("gesetzt");
    expect(await page.content()).not.toContain("sk-e2e-geheim");

    // 2. Datenschutzerklärung nennt beide Arten, keine Namen
    await page.goto("/datenschutz");
    await expect(page.locator("main")).toContainText("KI-Auswertung im eigenen Netz");
    await expect(page.locator("main")).toContainText("KI-Auswertung durch einen fremden Dienst");
    await expect(page.locator("main")).not.toContainText(lokal);

    // 3. Projekt: fremder Dienst wird deutlich gekennzeichnet; lokal zuweisen
    const project = `E2E KI ${id}`;
    await createProject(page, project);
    const projectUrl = page.url();
    await openSettings(page, "KI-Auswertung");
    const settings = page.getByTestId("llm-place-settings");
    await expect(page.getByTestId("llm-place-effective")).toContainText("Wirksam: keine");
    await settings.getByTestId("llm-place-mode").selectOption({ label: `${extern} — fremder Dienst` });
    await expect(settings.getByTestId("llm-place-notice")).toContainText("Fremder Dienst");
    await expect(settings.getByTestId("llm-place-notice")).toContainText("übertragen");
    await settings.getByTestId("llm-place-mode").selectOption({ label: `${lokal} — im eigenen Netz` });
    await expect(settings.getByTestId("llm-place-notice")).toContainText("Im eigenen Netz");
    await settings.getByRole("button", { name: "Speichern" }).click();
    await expect(settings.getByRole("status")).toContainText("Gespeichert");
    await expect(page.getByTestId("llm-place-effective")).toContainText(lokal);

    // 4. Topic ohne KI
    await page.goto(projectUrl);
    await createTopic(page, "Ohne KI");
    await page.getByTestId("topic-list").getByRole("link", { name: "Ohne KI" }).click();
    await expect(page.getByTestId("topic-title")).toHaveText("Ohne KI");
    const topicUrl = page.url();
    await openSettings(page, "KI-Auswertung");
    await expect(page.getByTestId("llm-place-effective")).toContainText("vom Projekt geerbt");
    await page.getByTestId("llm-place-mode").selectOption("none");
    await page.getByTestId("llm-place-settings").getByRole("button", { name: "Speichern" }).click();
    await expect(page.getByTestId("llm-place-effective")).toContainText("Wirksam: keine");

    // 5. Notiz am Projekt → Kurzfassung erscheint (automatisch erzeugt, Stichworte als Suchlinks)
    const noteUrl = await newNote(page, projectUrl, "Vorratskammer", `Im Regal steht ${word} vom Herbst. Die Gläser werden im Keller kühl gelagert.`);
    await expect(async () => {
      await page.goto(noteUrl);
      await expect(page.getByTestId("llm-summary")).toHaveAttribute("data-state", "done", { timeout: 2000 });
    }).toPass({ timeout: 90_000 });
    await expect(page.getByTestId("llm-summary-badge")).toHaveText("automatisch erzeugt");
    await expect(page.getByTestId("llm-summary-text")).toContainText("Vorratskammer");
    await expect(page.getByTestId("llm-summary-origin")).toContainText(lokal);
    await expect(page.getByTestId("llm-summary-keywords").getByRole("link").first()).toHaveAttribute("href", /^\/suche\?q=/);

    // 6. Notiz im Topic ohne KI: keine Kurzfassung, nichts davon beim Endpunkt
    const topicNoteUrl = await newNote(page, topicUrl, "Ohne KI Notiz", `Auch hier steht ${word}, dazu ${secret} nur für dieses Topic.`);
    await page.goto(topicNoteUrl);
    await expect(page.getByTestId("index-status")).toHaveAttribute("data-state", "INDEXED", { timeout: 90_000 });
    await page.waitForTimeout(3000);
    await page.reload();
    await expect(page.getByTestId("llm-summary")).toHaveCount(0);
    expect(await fakeLog()).not.toContain(secret);

    // 7. Suche: Antwort nur auf Wunsch, gestreamt, mit Quellen; Topic-Treffer nicht berücksichtigt
    await page.goto(`/suche?q=${encodeURIComponent(word)}`);
    await expect(page.getByTestId("search-hit").first()).toBeVisible();
    const answer = page.getByTestId("llm-answer");
    await expect(answer).toHaveAttribute("data-state", "idle");
    await expect(answer.getByTestId("llm-answer-text")).toHaveCount(0);
    await answer.getByTestId("llm-answer-start").click();
    await expect(answer).toHaveAttribute("data-state", "done", { timeout: 30_000 });
    await expect(answer.getByTestId("llm-answer-text")).toContainText("Laut den Unterlagen");
    await expect(answer.getByTestId("llm-answer-endpoint")).toContainText(lokal);
    await expect(answer.getByTestId("llm-answer-sources").getByRole("link", { name: "Vorratskammer" })).toBeVisible();
    // Quellenangabe [1] verlinkt in die App
    await expect(answer.getByTestId("llm-answer-text").getByRole("link", { name: "[1]" })).toHaveAttribute("href", /\/notizen\//);
    await answer.getByTestId("llm-answer-excluded").locator("summary").click();
    await expect(answer.getByTestId("llm-answer-excluded")).toContainText("Ohne KI Notiz");
    await expect(answer.getByTestId("llm-answer-excluded")).toContainText("keine KI-Auswertung eingerichtet");
    expect(await fakeLog()).not.toContain(secret);

    // Mobil: Suche mit Antwort, Verwaltung und Projekt ohne waagerechtes Scrollen
    await page.setViewportSize({ width: 375, height: 800 });
    await noOverflow(page);
    await page.goto("/verwaltung/ki");
    await expect(page.getByTestId("llm-endpoint").first()).toBeVisible();
    await noOverflow(page);
    await page.goto(`${projectUrl}/ki`);
    await expect(page.getByTestId("llm-place-settings")).toBeVisible();
    await noOverflow(page);
    await page.setViewportSize({ width: 1280, height: 800 });

    // 8. Endpunkt nicht erreichbar: klare Meldung, Treffer bleiben
    await page.goto("/verwaltung/ki");
    const card = page.locator(`[data-testid=llm-endpoint][data-name="${lokal}"]`);
    await card.locator("summary", { hasText: "Bearbeiten" }).click();
    await card.getByLabel("Adresse").fill("http://127.0.0.1:9/v1");
    await card.getByRole("button", { name: "Speichern" }).click();
    await expect(card.getByRole("status")).toContainText("Gespeichert");
    await page.goto(`/suche?q=${encodeURIComponent(word)}`);
    await page.getByTestId("llm-answer-start").click();
    await expect(page.getByTestId("llm-answer-error")).toContainText("nicht erreichbar", { timeout: 30_000 });
    await expect(page.getByTestId("search-hit").first()).toBeVisible();
    await page.goto("/verwaltung/ki");
    await expect(page.locator(`[data-testid=llm-endpoint][data-name="${lokal}"]`).getByTestId("llm-status")).toContainText("nicht erreichbar");

    // Ausgeschaltet: der Ort zeigt es, kein Rückfall
    const card2 = page.locator(`[data-testid=llm-endpoint][data-name="${lokal}"]`);
    await card2.locator("summary", { hasText: "Bearbeiten" }).click();
    await card2.getByLabel("Eingeschaltet").uncheck();
    await card2.getByRole("button", { name: "Speichern" }).click();
    await expect(card2.getByTestId("llm-status")).toContainText("ausgeschaltet");
    await page.goto(`${projectUrl}/ki`);
    await expect(page.getByTestId("llm-place-effective")).toContainText("ausgeschaltet");
    await page.goto(`/suche?q=${encodeURIComponent(word)}`);
    await expect(page.getByTestId("search-hit").first()).toBeVisible();
    await expect(page.getByTestId("llm-answer")).toHaveCount(0);

    // 9. Nicht-Admin: keine Endpunkt-Verwaltung
    const email = `e2e-ki-${id}@example.test`;
    await inviteUser(page, email);
    const other = await loggedInPage(browser, email);
    await other.goto("/verwaltung/ki");
    await expect(other).not.toHaveURL(/\/verwaltung\/ki/);
    await expect(other.getByRole("heading", { name: "KI-Endpunkte" })).toHaveCount(0);
    await other.context().close();
  } finally {
    await page.setViewportSize({ width: 1280, height: 800 });
    // Aufräumen: Endpunkte löschen (instanzweit, Datenschutzerklärung wieder ohne KI)
    for (const name of [lokal, extern]) {
      await page.goto("/verwaltung/ki");
      const c = page.locator(`[data-testid=llm-endpoint][data-name="${name}"]`);
      if ((await c.count()) === 0) continue;
      await c.getByRole("button", { name: "Endpunkt löschen" }).click();
      await expect(c).toHaveCount(0);
    }
  }
  await page.goto("/datenschutz");
  await expect(page.locator("main")).not.toContainText("KI-Auswertung");
});
