import { expect, type Browser, type Frame, type Locator, type Page, type Request } from "@playwright/test";

export const ADMIN_EMAIL = process.env.E2E_ADMIN_EMAIL ?? "e2e-admin@example.test";

/** Adresse der Startseite „Übersicht“ (Ziel nach der Anmeldung). */
export const HOME_URL = /^https?:\/\/[^/]+\/$/;

/** Fehlermeldung eines Formulars (ohne den Routen-Ansager von Next, der ebenfalls role=alert hat). */
export function formAlert(page: Page) {
  return page.locator("[role=alert]:not(#__next-route-announcer__)");
}

/** Eindeutiger Zusatz für Namen, damit Specs sich nicht in die Quere kommen. */
export function uid(): string {
  return `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
}

/** Anmeldung über den Dev-Login (nur in der E2E-Umgebung freigeschaltet). */
export async function devLogin(page: Page, email: string) {
  await page.goto("/login");
  await page.getByLabel("Dev-Login (nur lokal)").fill(email);
  await page.getByRole("button", { name: "Anmelden" }).click();
}

/**
 * Führt `load` aus (`goto`, `reload`, Anmeldung: ein volles Laden) und wartet,
 * bis React den App-Rahmen übernommen hat. Der Server liefert Knöpfe und Menüs
 * fertig sichtbar aus; unter Last klickt Playwright, bevor das JavaScript da
 * ist, und der Klick geht verloren.
 * Regel: docs/komponenten/tests.md#erst-bedienen-wenn-react-übernommen-hat.
 *
 * Zeichen dafür ist die Echtzeitverbindung: `RealtimeProvider` im App-Rahmen
 * öffnet sie in einem Effekt, also zusammen mit den Tastatur- und Klickhörern von
 * Seitenleiste und Menüs. Die Eigenschaft `__reactProps$…` am Element taugt
 * nicht: React setzt sie schon, während es noch auf Skriptteile wartet.
 */
export async function untilLive<T>(page: Page, load: () => Promise<T>): Promise<T> {
  let live = false;
  const onSocket = () => void (live = true);
  // Eine späte Verbindung der vorigen Seite zählt nicht.
  const onNavigated = (f: Frame) => void (f === page.mainFrame() && (live = false));
  page.on("websocket", onSocket);
  page.on("framenavigated", onNavigated);
  try {
    const result = await load();
    await expect.poll(() => live, { message: "React hat die Seite nicht übernommen (keine Echtzeitverbindung)", timeout: 15_000 }).toBe(true);
    return result;
  } finally {
    page.off("websocket", onSocket);
    page.off("framenavigated", onNavigated);
  }
}

/** Anmelden und warten, bis die Übersicht bedienbar ist. */
async function loginToHome(page: Page, email: string) {
  await untilLive(page, async () => {
    await devLogin(page, email);
    await expect(page).toHaveURL(HOME_URL);
  });
}

export async function loginAsAdmin(page: Page) {
  await loginToHome(page, ADMIN_EMAIL);
}

/** Neuer Browser-Kontext mit angemeldetem Nutzer. */
export async function loggedInPage(browser: Browser, email: string): Promise<Page> {
  const ctx = await browser.newContext();
  const page = await ctx.newPage();
  await loginToHome(page, email);
  return page;
}

/** Bestätigungsdialoge (Löschen, Widerrufen) automatisch annehmen. */
export function acceptDialogs(page: Page) {
  page.on("dialog", (d) => void d.accept());
}

/** Benutzerverwaltung (Liste, Einladen); Instanz-Einstellungen stehen unter /verwaltung. */
export const USERS_URL = "/verwaltung/benutzer";

/** Lädt einen Nutzer in der Benutzerverwaltung ein (Rolle Nutzer). */
export async function inviteUser(page: Page, email: string) {
  await page.goto(USERS_URL);
  await page.getByLabel("E-Mail").fill(email);
  await page.getByRole("button", { name: "Einladen" }).click();
  await expect(page.getByText(`${email} eingeladen.`)).toBeVisible();
}

/**
 * Klappt ein `<details>` (über seine Test-ID) auf, falls es zu ist — für
 * eingeklappte Anlege-Formulare („+ Topic“, „+ Aufgabe“ …), das Menü „Mehr“
 * einer Notiz/eines Links und das Konto-Menü.
 */
export async function expand(page: Page, testId: string) {
  const details = page.getByTestId(testId);
  await expect(details).toHaveCount(1);
  if ((await details.getAttribute("open")) === null) await details.locator("summary").first().click();
  await expect(details).toHaveAttribute("open", "");
}

/** Menü „Mehr“ einer Detailseite (Suchindex, Teilen, Verschieben, Löschen …). */
export const openMoreMenu = (page: Page) => expand(page, "content-more");

/** Nach einer Aktion unter „Mehr“: Menü zu, Ergebnis unten, Fokus auf dem Knopf. */
export async function expectMoreMenuDone(page: Page, message: string | RegExp) {
  await expect(page.getByTestId("toast")).toContainText(message);
  await expect(page.getByTestId("content-more")).not.toHaveAttribute("open");
  await expect(page.getByTestId("content-more").locator("summary")).toBeFocused();
}

/**
 * Abschnitte eines Projekts bzw. Topics (Leiste links bzw. schmal die
 * Reiterzeile; beide heißen „Bereiche“, sichtbar ist je Breite eine). Nötig,
 * weil „Notizen“ auch in der Seitenleiste steht.
 */
export const sections = (page: Page) => page.getByRole("navigation", { name: "Bereiche" });

const SETTINGS_PATH = { Profil: "profil", Mitglieder: "mitglieder", "KI-Auswertung": "ki", "Export und Sicherung": "sicherung" } as const;

/**
 * Einstellungsseite des aktuellen Projekts bzw. Topics über die
 * Abschnittsleiste öffnen. Schmal stehen die Einstellungen hinter dem Reiter
 * „Einstellungen“ (dann eine zweite Zeile mit den Unterseiten).
 */
export async function openSettings(page: Page, label: keyof typeof SETTINGS_PATH) {
  const direct = sections(page).getByRole("link", { name: label, exact: true });
  if (await direct.isVisible()) {
    await direct.click();
  } else {
    await sections(page).getByRole("link", { name: "Einstellungen", exact: true }).click();
    await page.getByRole("navigation", { name: "Einstellungen" }).getByRole("link", { name: label, exact: true }).click();
  }
  await expect(page).toHaveURL(new RegExp(`/${SETTINGS_PATH[label]}$`));
}

/**
 * Leiste der persönlichen Einstellungen und der Verwaltung (gruppiert,
 * docs/komponenten/oberflaeche.md#einstellungen). Je Breite ist genau eine
 * Form sichtbar: Leiste ab 1024 px, darunter eine Zeile bzw. am Handy die
 * Liste auf /einstellungen.
 */
export const settingsNav = (page: Page) => page.getByRole("navigation", { name: "Einstellungen" });

/** Neue Person einladen und in einem eigenen Browser-Kontext anmelden (persönliche Einstellungen bleiben dort). */
export async function freshUser(page: Page, browser: Browser, prefix: string): Promise<{ email: string; user: Page }> {
  const email = `${prefix}-${uid()}@example.test`;
  await loginAsAdmin(page);
  await inviteUser(page, email);
  return { email, user: await loggedInPage(browser, email) };
}

/** Konto-Menü oben rechts (Einstellungen, Hilfe, Verwaltung, Abmelden). */
export const openAccountMenu = (page: Page) => expand(page, "account-menu");

/** Abmelden über das Konto-Menü (Desktop). */
export async function signOut(page: Page) {
  await openAccountMenu(page);
  await page.getByTestId("account-menu").getByRole("button", { name: "Abmelden" }).click();
}

/** Legt ein Projekt an und landet auf seiner Übersicht. */
export async function createProject(page: Page, name: string) {
  await page.goto("/projekte");
  await expand(page, "new-project");
  await page.locator("#new-project-name").fill(name);
  await page.getByRole("button", { name: "Projekt anlegen" }).click();
  await expect(page.getByTestId("project-title")).toHaveText(name);
}

/** Kennung des gerade geöffneten Projekts (nur auf Seiten am Projekt) — z. B. um eine Suche auf den eigenen Ort einzugrenzen. */
export async function openProjectId(page: Page): Promise<string> {
  const id = await page.getByTestId("project-title").getAttribute("data-project-id");
  expect(id).toBeTruthy();
  return id!;
}

export async function createTopic(page: Page, name: string) {
  await expand(page, "new-topic");
  await page.locator("#new-topic-name").fill(name);
  await page.getByRole("button", { name: "Topic anlegen" }).click();
  await expect(page.getByTestId("topic-list").getByRole("link", { name, exact: true })).toBeVisible();
}

/**
 * Ortswahl (`PlacePicker`) bedienen: Knopf des Felds mit der Beschriftung
 * `field` öffnen, nach Topic (bzw. Projekt) suchen und den Ort
 * „Projekt › Topic“ (ohne Topic: „Projekt“ = direkt am Projekt) wählen.
 * Wartet, bis die Komponente das native `<select>` nach der Hydration
 * ersetzt hat. `scope` grenzt bei mehreren gleich beschrifteten Feldern ein.
 */
export async function pickPlace(scope: Page | Locator, field: string, project: string, topic?: string | null) {
  const page = "goto" in scope ? scope : scope.page();
  const picker = scope.locator("[data-place-picker]").filter({ has: page.locator(":scope > span", { hasText: new RegExp(`^${escapeRegex(field)}$`) }) }).first();
  const button = picker.locator(":scope > button").first();
  await expect(button).toBeVisible();
  await button.click();
  const label = topic ? `${project} › ${topic}` : project;
  await picker.getByRole("combobox").fill(topic ?? project);
  const option = page.locator(`[data-testid="picker-place"][data-label=${JSON.stringify(label)}]`).first();
  await option.click();
  await expect(button).toContainText(label);
}

function escapeRegex(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/**
 * Führt `action` aus (Klick, Auswahl, Taste) und wartet, bis der Server das
 * dadurch ausgelöste Speichern beantwortet hat. Nötig, wenn danach neu
 * geladen, die Seite gewechselt oder in einem anderen Browser-Kontext
 * nachgesehen wird und die Oberfläche den neuen Stand schon VOR der Antwort
 * zeigt (Schalter, Auswahlfelder, Kästchen) — ein Neuladen bricht die Anfrage
 * sonst ab. Regel: docs/komponenten/tests.md#warten-bis-gespeichert-ist.
 *
 * Erkannt wird die ANFRAGE, nicht irgendeine Antwort: Gehorcht wird vor der
 * Aktion, und es zählt die erste passende Anfrage, die danach losgeht. Die
 * Antwort einer schon vorher laufenden Anfrage zählt also nicht.
 *  - Ohne `api`: eine Server Action der gerade offenen Seite — POST an deren
 *    Pfad mit Kopfzeile `next-action` (oder, vor der Hydration, das
 *    gewöhnliche Absenden des Formulars).
 *  - Mit `api`: Speichern über einen Route-Handler, z. B.
 *    `{ method: "PUT", path: /^\/api\/notizen\/[^/]+$/ }`.
 *
 * Grenzen: Löst die Seite im selben Augenblick von selbst eine weitere Server
 * Action aus, lassen sich die beiden nicht unterscheiden; löst `action` mehrere
 * aus, zählt die erste. Und „beantwortet“ heißt nicht „angenommen“: Lehnt die
 * Action ab, kommt trotzdem Status 200. Was gespeichert ist, prüft weiterhin
 * die Zusicherung danach.
 */
export async function untilSaved<T>(page: Page, action: () => Promise<T>, api?: { method: "POST" | "PUT" | "PATCH" | "DELETE"; path: RegExp }): Promise<T> {
  const here = new URL(page.url()).pathname;
  const matches = (r: Request) => {
    const { pathname } = new URL(r.url());
    if (api) return r.method() === api.method && api.path.test(pathname);
    return r.method() === "POST" && pathname === here && (r.headers()["next-action"] !== undefined || r.isNavigationRequest());
  };
  const [request, result] = await Promise.all([page.waitForRequest(matches, { timeout: 15_000 }), action()]);
  // Ohne Antwort (abgebrochen) 0; Umleitungen nach dem Speichern sind 303.
  const status = (await request.response())?.status() ?? 0;
  expect(status >= 200 && status < 400, `Speichern beantwortet mit ${status}: ${request.method()} ${request.url()}`).toBe(true);
  return result;
}

/** Schalter (`role="switch"`) in `scope` auf den gewünschten Stand bringen und das Speichern abwarten. */
export async function setSwitch(scope: Locator, on: boolean) {
  const sw = scope.getByRole("switch");
  if ((await sw.getAttribute("aria-checked")) !== String(on)) await untilSaved(scope.page(), () => sw.click());
  // Erst danach vergleichen: Während des Speicherns zeigt er schon den gewünschten Stand, bei einer Ablehnung springt er zurück.
  await expect(sw).not.toHaveAttribute("aria-busy", "true");
  await expect(sw).toHaveAttribute("aria-checked", String(on));
}

/**
 * Auswahlfeld „Zugriff auf Topic …“ beim Anlegen oder Bearbeiten eines
 * API-Keys. Die Topics eines Projekts sind eingeklappt, solange keines ein
 * Recht hat; der Helfer klappt sie auf und liefert das bedienbare Feld.
 */
export async function topicAccess(page: Page, project: string, topic: string): Promise<Locator> {
  const row = page.getByTestId("scope-project").filter({ has: page.getByLabel(`Zugriff auf Projekt ${project}`, { exact: true }) });
  const details = row.locator("details");
  await expect(details).toHaveCount(1);
  if ((await details.getAttribute("open")) === null) await details.locator("summary").click();
  const select = row.getByLabel(`Zugriff auf Topic ${topic}`, { exact: true });
  await expect(select).toBeVisible();
  return select;
}
