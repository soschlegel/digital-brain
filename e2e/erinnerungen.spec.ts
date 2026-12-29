/**
 * Erinnerungen (docs/komponenten/erinnerungen.md): Einstellungen-Seite,
 * Push einschalten mit erteilter Berechtigung (Abo im Browser nachgebildet,
 * siehe support/push.ts — Headless-Chromium hat keinen Push-Dienst),
 * Testmitteilung kommt entschlüsselt beim Schein-Push-Dienst an, Ausschalten
 * und Entfernen, Kontowechsel im selben Browser und fremde Adresse mit
 * falschen Schlüsseln, Service Worker zeigt eine zugestellte Push-Nachricht als
 * Mitteilung (über CDP), Bereich „Heute“ und Zähler, Zeiten speichern, Ort
 * stumm schalten, Mobilprofil ohne Überlauf.
 *
 * Nicht prüfbar im Headless-Browser: ein echtes Abo bei FCM/Mozilla/Apple,
 * die Zustellung durch echte Push-Dienste, das Aussehen der Mitteilung auf
 * Android/iOS und der Klick darauf (der ist als Vitest in
 * tests/misc/pwa.test.ts geprüft).
 */
import { devices, expect, test, type Browser, type Page } from "@playwright/test";

import { berlinDay, withDb } from "./support/db";
import { fillNote } from "./support/editor";
import { devLogin, expand, HOME_URL, loginAsAdmin, uid, setSwitch, untilSaved } from "./support/helpers";
import { fakeMessages, fakeSubscription, stubPushManager } from "./support/push";

const SETTINGS = "/einstellungen/erinnerungen";

// Die schlanke Headless-Shell von Chromium meldet Mitteilungen immer als
// „verweigert“ — der volle Chromium im neuen Headless-Modus kennt erteilte
// Berechtigungen (Playwright installiert beide).
test.use({ channel: "chromium" });

/** Fälligkeit direkt im Index setzen: Vergangene Daten erkennt die Zeit-Erkennung bewusst nicht. */
async function setDue(text: string, iso: string) {
  await withDb((c) => c.query(`UPDATE "Task" SET "dueDate" = $1::date WHERE "text" = $2`, [iso, text]));
}

async function inviteNamed(page: Page, email: string, name: string) {
  await page.goto("/verwaltung/benutzer");
  await page.getByLabel("E-Mail").fill(email);
  await page.locator("#invite-name").fill(name);
  await page.getByRole("button", { name: "Einladen" }).click();
  await expect(page.getByText(`${email} eingeladen.`)).toBeVisible();
}

/** Neue Person mit Namen; Browser-Kontext mit erlaubten Mitteilungen. */
async function newPerson(page: Page, browser: Browser, opts: { mobile?: boolean } = {}) {
  const id = uid();
  const email = `erinnerung-${id}@example.test`;
  const name = `Rita${id}`;
  // Beim zweiten Aufruf im selben Test ist der Admin schon angemeldet; /login leitet dann zur Übersicht weiter.
  await page.goto("/login");
  if (new URL(page.url()).pathname === "/login") await loginAsAdmin(page);
  await inviteNamed(page, email, name);
  const pixel = devices["Pixel 7"];
  const ctx = await browser.newContext({
    permissions: ["notifications"],
    ...(opts.mobile ? { viewport: { width: 360, height: 780 }, userAgent: pixel.userAgent, deviceScaleFactor: pixel.deviceScaleFactor, isMobile: true, hasTouch: true } : {}),
  });
  const p = await ctx.newPage();
  await devLogin(p, email);
  await expect(p).toHaveURL(HOME_URL);
  return { page: p, name, id };
}

/** „D.M.YYYY“ für einen Tag relativ zu heute (Berlin). */
function day(offset: number): string {
  const [y, m, d] = berlinDay(offset).split("-").map(Number);
  return `${d}.${m}.${y}`;
}

async function createProjectWithNote(page: Page, name: string, content: string): Promise<string> {
  await page.goto("/projekte");
  await expand(page, "new-project");
  await page.locator("#new-project-name").fill(name);
  await page.getByRole("button", { name: "Projekt anlegen" }).click();
  await expect(page.getByTestId("project-title")).toHaveText(name);
  const base = page.url();
  await page.goto(`${base}/notizen/neu`);
  await page.getByLabel("Titel").fill("Erledigen");
  await fillNote(page, content);
  await page.getByRole("button", { name: "Anlegen" }).click();
  await expect(page.getByTestId("note-title")).toHaveText("Erledigen");
  return base;
}

/** Wartet, bis der Service Worker die Seite steuert (nur Produktions-Build). */
async function waitForWorker(page: Page) {
  await page.waitForFunction(async () => Boolean(await navigator.serviceWorker.getRegistration("/").then((r) => r?.active)), undefined, { timeout: 20_000 });
}

test("Push einschalten, Testmitteilung beim Push-Dienst, ausschalten und entfernen", async ({ page, browser }) => {
  test.setTimeout(120_000);
  const { page: p } = await newPerson(page, browser);
  const sub = await fakeSubscription();
  await stubPushManager(p, sub);

  await p.goto(SETTINGS);
  await waitForWorker(p);
  await p.reload();
  await expect(p.getByTestId("push-device")).toHaveAttribute("data-state", "off");
  await expect(p.getByTestId("reminder-devices")).toContainText("Noch kein Gerät");
  await p.getByTestId("push-switch").click();
  await expect(p.getByTestId("push-on")).toBeVisible();
  await expect(p.getByTestId("reminder-device-item")).toHaveCount(1);
  await expect(p.getByTestId("reminder-device-item")).toContainText("Chrome");

  // Testmitteilung: verschlüsselt an den Schein-Dienst, dort entschlüsselt.
  await p.getByTestId("reminder-device-item").getByRole("button", { name: "Testmitteilung senden" }).click();
  await expect(p.getByTestId("reminder-device-item")).toContainText("Gesendet");
  await expect.poll(async () => (await fakeMessages(sub.id)).length).toBe(1);
  const [msg] = await fakeMessages(sub.id);
  expect(msg.payload).toMatchObject({ title: "Digital Brain", url: "/einstellungen/erinnerungen" });
  await p.reload();
  await expect(p.getByTestId("reminder-device-item")).toContainText("zuletzt zugestellt");

  // Nach dem Neuladen weiter „an“; Ausschalten entfernt das Gerät.
  await expect(p.getByTestId("push-on")).toBeVisible();
  await p.getByTestId("push-switch").click();
  await expect(p.getByTestId("push-device")).toHaveAttribute("data-state", "off");
  await expect(p.getByTestId("reminder-device-item")).toHaveCount(0);

  // Wieder an, dann über „Entfernen“ in der Liste.
  await p.getByTestId("push-switch").click();
  await expect(p.getByTestId("reminder-device-item")).toHaveCount(1);
  p.on("dialog", (d) => void d.accept());
  await p.getByTestId("reminder-device-item").getByRole("button", { name: "Entfernen" }).click();
  await expect(p.getByTestId("reminder-device-item")).toHaveCount(0);
  await p.reload();
  await expect(p.getByTestId("push-device")).toHaveAttribute("data-state", "off");
  await p.context().close();
});

test("Kontowechsel im selben Browser übernimmt das Abo; die Adresse allein reicht nicht", async ({ page, browser }) => {
  test.setTimeout(120_000);
  const enable = async (p: Page) => {
    await p.goto(SETTINGS);
    await waitForWorker(p);
    await p.reload();
    await expect(p.getByTestId("push-device")).toHaveAttribute("data-state", "off");
    await p.getByTestId("push-switch").click();
  };
  const { page: a } = await newPerson(page, browser);
  const sub = await fakeSubscription();
  await stubPushManager(a, sub);
  await enable(a);
  await expect(a.getByTestId("push-on")).toBeVisible();

  // Anderer Browser, der nur die Adresse kennt: abgelehnt, A bleibt angemeldet.
  const { page: b } = await newPerson(page, browser);
  await stubPushManager(b, { ...sub, keys: (await fakeSubscription()).keys });
  await enable(b);
  await expect(b.getByTestId("push-message")).toContainText("Push ließ sich auf diesem Gerät nicht einschalten");
  await expect(b.getByTestId("reminder-device-item")).toHaveCount(0);
  await a.reload();
  await expect(a.getByTestId("push-on")).toBeVisible();
  await b.context().close();

  // Selber Browser, anderes Konto: dasselbe Abo mit denselben Schlüsseln wechselt.
  const email = `erinnerung-${uid()}@example.test`;
  await inviteNamed(page, email, "Zweitkonto");
  await a.context().clearCookies();
  await devLogin(a, email);
  await expect(a).toHaveURL(HOME_URL);
  await enable(a);
  await expect(a.getByTestId("push-on")).toBeVisible();
  await a.getByTestId("reminder-device-item").getByRole("button", { name: "Testmitteilung senden" }).click();
  await expect.poll(async () => (await fakeMessages(sub.id)).length).toBe(1);
  await withDb(async (c) => {
    const { rows } = await c.query(`SELECT u."email" FROM "PushSubscription" s JOIN "User" u ON u."id" = s."userId" WHERE s."endpoint" = $1`, [sub.endpoint]);
    expect(rows).toEqual([{ email }]);
  });
  await a.context().close();
});

test("Abgelaufenes Abo (410) verschwindet nach der Testmitteilung", async ({ page, browser }) => {
  const { page: p } = await newPerson(page, browser);
  await stubPushManager(p, await fakeSubscription(true));
  await p.goto(SETTINGS);
  await waitForWorker(p);
  await p.reload();
  await p.getByTestId("push-switch").click();
  await expect(p.getByTestId("reminder-device-item")).toHaveCount(1);
  await p.getByTestId("reminder-device-item").getByRole("button", { name: "Testmitteilung senden" }).click();
  await expect(p.getByRole("alert").filter({ hasText: "nicht mehr angemeldet" })).toBeVisible();
  await p.reload();
  await expect(p.getByTestId("reminder-device-item")).toHaveCount(0);
  await p.context().close();
});

test("Echter Abo-Versuch im Headless-Browser: verständliche Meldung statt Absturz", async ({ page, browser }) => {
  const { page: p } = await newPerson(page, browser);
  await p.goto(SETTINGS);
  await waitForWorker(p);
  await p.reload();
  await p.getByTestId("push-switch").click();
  // Ohne Push-Dienst (kein FCM im Headless-Chromium) scheitert subscribe — die Seite sagt es.
  // Gelingt es doch, wäre die Adresse ein echter FCM-Host: dann ist das Gerät gelistet.
  await expect(p.getByTestId("push-message").or(p.getByTestId("push-on"))).toBeVisible({ timeout: 20_000 });
  const text = (await p.getByTestId("push-message").textContent().catch(() => "")) ?? "";
  test.info().annotations.push({ type: "Ergebnis", description: text || "echtes Abo angelegt" });
  console.log(`[erinnerungen] echter Abo-Versuch: ${text || "echtes Abo angelegt"}`);
  await p.context().close();
});

test("Service Worker zeigt eine zugestellte Push-Nachricht als Mitteilung", async ({ page, browser }) => {
  const { page: p } = await newPerson(page, browser);
  await p.goto(SETTINGS);
  await waitForWorker(p);
  const cdp = await p.context().newCDPSession(p);
  const regId = new Promise<string>((resolve) => {
    cdp.on("ServiceWorker.workerRegistrationUpdated", (e) => {
      const r = e.registrations.find((x) => x.scopeURL.endsWith("/") && !x.isDeleted);
      if (r) resolve(r.registrationId);
    });
  });
  await cdp.send("ServiceWorker.enable");
  const origin = new URL(p.url()).origin;
  const registrationId = await regId;
  // Im Gesamtlauf ging eine einzelne Zustellung schon verloren (Issue #117; der
  // Browser verwirft sie, wenn der Worker gerade nicht anläuft). Deshalb erneut
  // zustellen, bis die Mitteilung da ist — gleiche `tag`, also bleibt es bei einer.
  await expect(async () => {
    await cdp.send("ServiceWorker.deliverPushMessage", {
      origin,
      registrationId,
      data: JSON.stringify({ title: "Zahnarzt anrufen", body: "heute 15:00 Uhr · Familie", url: "/projekte/x/aufgaben", tag: "db-aufgabe-e2e" }),
    });
    await expect
      .poll(() => p.evaluate(async () => (await (await navigator.serviceWorker.getRegistration("/"))!.getNotifications()).map((n) => [n.title, n.body, n.tag])), { timeout: 8_000 })
      .toEqual([["Zahnarzt anrufen", "heute 15:00 Uhr · Familie", "db-aufgabe-e2e"]]);
  }).toPass({ timeout: 45_000 });
  await p.context().close();
});

test("Heute auf der Übersicht, Zähler, Zeiten speichern, Ort stumm schalten", async ({ page, browser }) => {
  test.setTimeout(120_000);
  const { page: p, name, id } = await newPerson(page, browser);
  const project = `Erinnern ${id}`;
  await createProjectWithNote(
    p,
    project,
    [`- [ ] Alte Rechnung @${name}`, `- [ ] Müll raus @${name} @${day(0)}`, `- [ ] Fenster putzen @${day(0)}`, `- [ ] Reifen wechseln @${name} @${day(4)}`, "- [ ] Irgendwann"].join("\n"),
  );

  await setDue(`Alte Rechnung @${name}`, berlinDay(-3));
  await p.goto("/");
  const today = p.getByTestId("overview-today");
  await expect(today.getByTestId("today-due-count")).toHaveText("2 heute fällig");
  await expect(today.getByTestId("today-overdue-count")).toHaveText("1 überfällig");
  await expect(today.getByTestId("task-item")).toHaveCount(3);
  await expect(today.getByTestId("overview-today-next")).toContainText("Reifen wechseln");
  await expect(p.getByTestId("nav-badge").first()).toContainText("1");
  // Die Liste darunter wiederholt „Heute“ nicht.
  await expect(p.getByTestId("overview-tasks").getByTestId("task-text").filter({ hasText: "Müll raus" })).toHaveCount(0);
  // Die Kachel zählt wie der Abschnitt; „Heute“ steht über „Zuletzt geändert“.
  await expect(p.getByTestId("tile-today")).toContainText("2 fällig · 1 überfällig");
  expect((await today.boundingBox())!.y).toBeLessThan((await p.getByTestId("recent-list").boundingBox())!.y);

  // Zeiten und Schalter speichern
  await p.goto(SETTINGS);
  const prefs = p.getByTestId("reminder-prefs");
  await prefs.getByLabel("Erinnerungszeit am Morgen").fill("07:30");
  await prefs.getByLabel("Vorlauf bei Aufgaben mit Uhrzeit").selectOption("15");
  await prefs.getByRole("button", { name: "Speichern" }).click();
  await expect(prefs.getByText("Gespeichert.")).toBeVisible();
  for (const key of ["showContent", "includeUnassigned"]) {
    const sw = prefs.getByTestId(`reminder-switch-${key}`);
    await untilSaved(p, () => sw.click());
    await expect(sw).not.toHaveAttribute("aria-busy", "true");
    await expect(sw).toHaveAttribute("aria-checked", "false");
  }
  await p.reload();
  await expect(prefs.getByLabel("Erinnerungszeit am Morgen")).toHaveValue("07:30");
  await expect(prefs.getByLabel("Vorlauf bei Aufgaben mit Uhrzeit")).toHaveValue("15");
  await expect(prefs.getByRole("switch", { name: "Inhalt in der Mitteilung zeigen" })).toHaveAttribute("aria-checked", "false");

  // Ohne nicht zugewiesene: „Fenster putzen“ fällt aus „Heute“.
  await p.goto("/");
  await expect(p.getByTestId("overview-today").getByTestId("today-due-count")).toHaveText("1 heute fällig");

  // Ort stumm: Zähler weg, „Heute“ zeigt weiter.
  await p.goto(SETTINGS);
  const place = p.getByTestId("reminder-place").filter({ hasText: project });
  await setSwitch(place, true);
  await expect(place).toHaveAttribute("data-muted", "1");
  await p.goto("/");
  await expect(p.getByTestId("nav-badge")).toHaveCount(0);
  await expect(p.getByTestId("overview-today").getByTestId("today-overdue-count")).toHaveText("1 überfällig");
  await p.goto(SETTINGS);
  await setSwitch(p.getByTestId("reminder-place").filter({ hasText: project }), false);
  await expect(p.getByTestId("reminder-place").filter({ hasText: project })).toHaveAttribute("data-muted", "0");
  await p.context().close();
});

test("Mobil: Einstellungen und Übersicht ohne waagerechtes Scrollen", async ({ page, browser }) => {
  const { page: p, name } = await newPerson(page, browser, { mobile: true });
  const long = `Sehr lange Aufgabe mit vielen Wörtern damit der Platz knapp wird @${name}`;
  await createProjectWithNote(p, `Handy ${uid()}`, `- [ ] ${long}`);
  await setDue(long, berlinDay(-1));
  for (const url of [SETTINGS, "/"]) {
    await p.goto(url);
    await expect(p.locator("h1")).toBeVisible();
    const m = await p.evaluate(() => ({ sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth }));
    expect(m.sw, `${url}: scrollWidth ${m.sw} > clientWidth ${m.cw}`).toBeLessThanOrEqual(m.cw);
  }
  await expect(p.getByTestId("bottom-nav").getByTestId("nav-badge")).toBeVisible();
  await p.context().close();
});
