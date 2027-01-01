/**
 * Screenshots für README, Betriebsdoku und Anwender-Hilfe aus der laufenden
 * App — mit erfundenen Beispieldaten (Projekt „Haus & Garten“, Anna und Ben).
 * Läuft nur über playwright.doku.config.ts, nie im normalen E2E-Lauf.
 *
 *   $env:E2E_ADMIN_EMAIL="anna@example.org"
 *   npm run test:e2e -- --config=playwright.doku.config.ts
 *
 * Nur einzelne Bilder neu schreiben (der Ablauf läuft trotzdem ganz, weil die
 * Bilder aufeinander aufbauen): $env:DOKU_BILDER="verwaltung,benutzer-rechte"
 *
 * Inhalte entstehen über die Oberfläche (Projekt, Topics, Mitglieder,
 * API-Key) und über MCP mit diesem Key (Notizen, Links, Dateien, Grafik,
 * Transfer) — schneller und robuster als jede Eingabe einzeln.
 *
 * Vor jedem Bild wird die lokale Adresse (http://localhost:<port>) in der
 * Seite durch https://brain.example.de ersetzt, damit die Bilder zeigen, was
 * eine echte Installation zeigt. Sonst wird nichts verändert.
 */
import { mkdirSync } from "node:fs";
import path from "node:path";

import { chromium, expect, request, test, type APIRequestContext, type BrowserContextOptions, type Locator, type Page } from "@playwright/test";

import { deepAbapProject, zipFiles } from "../tests/support/abap";
import { makePdf } from "../tests/support/fixtures";

import { berlinDay, withDb } from "../e2e/support/db";
import { fillNote, noteSource } from "../e2e/support/editor";
import { acceptDialogs, createProject, createTopic, devLogin, expand, HOME_URL, inviteUser, loginAsAdmin, openAccountMenu, openMoreMenu, pickPlace, setSwitch, untilSaved } from "../e2e/support/helpers";
import { fakeSubscription, stubPushManager } from "../e2e/support/push";

const OUT = path.join(process.cwd(), "public", "hilfe-bilder");
const SHOWN_ORIGIN = "https://brain.example.de";
const BEN = "ben@example.org";

/** Lokale Adresse in allen Texten und Eingabefeldern durch die Beispieladresse ersetzen. */
async function maskOrigin(page: Page) {
  await page.evaluate((shown) => {
    const local = location.origin;
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      if (n.nodeValue?.includes(local)) n.nodeValue = n.nodeValue.split(local).join(shown);
    }
    for (const el of Array.from(document.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>("input, textarea"))) {
      if (el.value.includes(local)) el.value = el.value.split(local).join(shown);
    }
  }, SHOWN_ORIGIN);
}

async function settle(page: Page) {
  await page.waitForLoadState("networkidle").catch(() => undefined);
  await page.evaluate(() => document.fonts.ready.then(() => undefined));
  // Kein blinkender Cursor, keine Fokusringe aus der Bedienung.
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur?.());
  await page.mouse.move(0, 0);
}

/** Nur diese Bilder schreiben (DOKU_BILDER, durch Komma getrennt); leer = alle. */
const ONLY = new Set(
  (process.env.DOKU_BILDER ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean),
);

/** Bild der sichtbaren Seite bzw. eines Bereichs speichern. */
async function shot(page: Page, name: string, target?: Locator, fullPage = false) {
  if (ONLY.size > 0 && !ONLY.has(name)) return;
  await settle(page);
  await maskOrigin(page);
  const file = path.join(OUT, `${name}.png`);
  const opts = { path: file, animations: "disabled" as const, caret: "hide" as const };
  if (target) await target.screenshot(opts);
  else await page.screenshot({ ...opts, fullPage });
}

/** Ausschnitt der Seite (z. B. ein offenes Menü samt Knopf) speichern. */
async function clipShot(page: Page, name: string, clip: { x: number; y: number; width: number; height: number }, fullPage = false) {
  if (ONLY.size > 0 && !ONLY.has(name)) return;
  await settle(page);
  await maskOrigin(page);
  // fullPage: Ausschnitt darf über den sichtbaren Bereich hinausreichen (Koordinaten der Seite).
  await page.screenshot({ path: path.join(OUT, `${name}.png`), clip, fullPage, animations: "disabled", caret: "hide" });
}

/** Das ganze geöffnete Menü „Mehr“ mit dem Knopf darüber. Im üblichen Fenster scrollt es in sich, deshalb kurz ein hohes. */
async function moreMenuShot(page: Page, name: string) {
  const usual = page.viewportSize()!;
  await page.setViewportSize({ width: usual.width, height: 1600 });
  await openMoreMenu(page);
  await page.evaluate(() => window.scrollTo(0, 0));
  const button = (await page.getByTestId("content-more").locator("summary").boundingBox())!;
  const panel = (await page.getByTestId("content-more").locator("summary + div").boundingBox())!;
  const x = Math.max(0, panel.x - 16);
  await clipShot(page, name, { x, y: Math.max(0, button.y - 12), width: Math.min(usual.width - x, panel.width + 32), height: panel.y + panel.height - button.y + 28 }, true);
  await page.setViewportSize(usual);
}

/** Öffentliche Links in der Administration ein- bzw. ausschalten. */
async function setPublicSharing(page: Page, on: boolean) {
  await page.goto("/verwaltung");
  await setSwitch(page.getByTestId("public-share-settings"), on);
  await expect(page.getByTestId("public-share-settings-status")).toContainText(on ? "Eingeschaltet" : "Ausgeschaltet");
}

let rpcId = 0;
async function callTool(api: APIRequestContext, key: string, name: string, args: Record<string, unknown>): Promise<string> {
  const res = await api.post("/api/mcp", {
    headers: {
      "Content-Type": "application/json",
      Accept: "application/json, text/event-stream",
      "MCP-Protocol-Version": "2025-06-18",
      Authorization: `Bearer ${key}`,
    },
    data: { jsonrpc: "2.0", id: ++rpcId, method: "tools/call", params: { name, arguments: args } },
  });
  expect(res.status(), name).toBe(200);
  const body = (await res.json()) as { result?: { content?: Array<{ text?: string }>; isError?: boolean } };
  const text = (body.result?.content ?? []).map((c) => c.text ?? "").join("\n");
  expect(body.result?.isError, `${name}: ${text}`).not.toBe(true);
  return text;
}

function idOf(text: string): string {
  const m = /\(id ([^,)\s]+)/.exec(text);
  expect(m, text).not.toBeNull();
  return m![1];
}

const PLANT_NOTE = `Was wann ins Hochbeet kommt. Erde im März auffüllen, dann nach Plan säen.

## Pflanzplan

| Reihe | Pflanze | Aussaat | Ernte |
|---|---|---|---|
| 1 | Radieschen | März | April |
| 2 | Salat | April | Juni |
| 3 | Möhren | April | August |
| 4 | Buschbohnen | Mai | Juli |

## Zu erledigen

- [x] Kompost untermischen
- [x] Schneckenkragen besorgen
- [ ] Tropfschlauch verlegen bis @Freitag @ben
- [ ] Erde nachfüllen @nächste Woche
`;

const WATER_NOTE = `Die Bewässerung läuft über eine kleine Steuerung im Gartenhaus.

## Zeiten

\`\`\`yaml
zonen:
  hochbeet:
    start: "06:30"
    dauer_min: 12
  rasen:
    start: "21:00"
    dauer_min: 20
    nur_wenn_trocken: true
\`\`\`

> Bei Frostgefahr die Leitung im Oktober entleeren.
`;

const SHED_NOTE = `Jedes Jahr vor dem ersten Frost.

- [ ] Wasserhahn abdrehen und Leitung entleeren
- [ ] Regentonne leeren und umdrehen
- [ ] Gartenschlauch aufrollen und reinholen
- [ ] Rasenmäher säubern, Benzin ablassen
- [ ] Gartenmöbel abdecken
- [ ] Kübelpflanzen ins Haus
- [ ] Fenster und Tür abdichten
- [ ] Mäusefallen aufstellen
`;

test("Screenshots für Doku und Hilfe", async ({ page, browser, baseURL }) => {
  test.setTimeout(15 * 60_000);
  mkdirSync(OUT, { recursive: true });
  acceptDialogs(page);

  // --- Grundgerüst über die Oberfläche ------------------------------------
  await loginAsAdmin(page);
  await inviteUser(page, BEN);
  await inviteUser(page, "clara@example.org");
  await page.goto("/projekte");
  await expand(page, "new-project");
  await page.locator("#new-project-name").fill("Haus & Garten");
  await page.locator("#new-project-description").fill("Alles rund um Haus, Garten und Haustechnik.");
  await page.getByRole("button", { name: "Projekt anlegen" }).click();
  await expect(page.getByTestId("project-title")).toHaveText("Haus & Garten");
  const projectUrl = page.url();
  await createTopic(page, "Garten");
  await createTopic(page, "Heizung");
  await createTopic(page, "Küche");
  await createProject(page, "Rezepte");
  await createProject(page, "Urlaub 2027");
  // Mehr Projekte, damit die Seitenleiste zeigt, wie sich die Farben verteilen.
  for (const name of ["Familie", "Arbeit", "Spaßprojekte", "Fotos"]) await createProject(page, name);

  // Ben liest im Projekt mit.
  await page.goto(`${projectUrl}/mitglieder`);
  const benValue = await page.getByLabel("Nutzer").locator("option", { hasText: BEN }).getAttribute("value");
  await page.getByLabel("Nutzer").selectOption(benValue!);
  await page.getByLabel("Rolle", { exact: true }).selectOption("EDITOR");
  await page.getByRole("button", { name: "Hinzufügen" }).click();
  await expect(page.getByTestId(`member-${BEN}`)).toBeVisible();

  // API-Key mit Schreibrecht am Projekt und Transfer „Ablegen“.
  await page.goto("/einstellungen/api-keys");
  await page.getByLabel("Name", { exact: true }).fill("Laptop – Claude Code");
  await page.getByLabel("Gültig").selectOption("90");
  await page.getByLabel("Zugriff auf Projekt Haus & Garten").selectOption("WRITE");
  await page.getByLabel("Transfer (persönliche Ablage)").selectOption("SEND");
  await page.getByRole("button", { name: "Key anlegen" }).click();
  const key = ((await page.getByTestId("new-api-key").textContent()) ?? "").trim();
  expect(key).toMatch(/^dbk_/);

  // --- Inhalte über MCP ---------------------------------------------------
  const api = await request.newContext({ baseURL });
  const project = new URL(projectUrl).pathname.split("/").pop()!;
  const pdf = makePdf(
    [
      ["Wartungsvertrag Gastherme", "Vertragsnummer 2026-0815", "Jahreswartung im Herbst, Abgasmessung inklusive.", "Notdienst: werktags 7 bis 18 Uhr."],
      ["Leistungen", "Reinigung Brenner und Waermetauscher", "Pruefung Ausdehnungsgefaess", "Protokoll an den Kunden"],
      ["Kuendigung", "Drei Monate zum Ende des Vertragsjahres."],
    ],
  );
  const pdfId = idOf(
    await callTool(api, key, "upload_file", { project, topic: "heizung", name: "Wartungsvertrag.pdf", base64: pdf.toString("base64"), tags: ["Wartung", "Vertrag"] }),
  );
  await callTool(api, key, "upload_file", { project, topic: "garten", name: "Saatgut.csv", text: "Pflanze;Sorte;Menge\nRadieschen;Riesenbutter;1 Tüte\nMöhren;Nantaise;2 Tüten\nSalat;Lollo Rosso;1 Tüte\n" });
  await callTool(api, key, "upload_file", { project, topic: "kueche", name: "Maße Küche.md", text: "# Maße Küche\n\n- Breite Fensterwand: 3,40 m\n- Tiefe: 2,85 m\n- Höhe Fensterbank: 0,92 m\n" });

  const manualId = idOf(
    await callTool(api, key, "create_link", {
      project,
      topic: "heizung",
      url: "https://example.org/therme/bedienungsanleitung",
      title: "Bedienungsanleitung Gastherme",
      description: "Hersteller-Seite mit Anleitung und Fehlercodes.",
      tags: ["Wartung"],
    }),
  );
  await callTool(api, key, "create_link", { project, topic: "garten", url: "https://example.org/hochbeet-anlegen", title: "Hochbeet richtig befüllen", description: "Schichten von unten nach oben: Äste, Laub, Kompost, Erde.", tags: ["Hochbeet"] });
  await callTool(api, key, "create_link", { project, topic: "garten", url: "https://example.org/mischkultur-tabelle", description: "Wer passt neben wen?" });
  await callTool(api, key, "create_link", { project, topic: "kueche", url: "https://example.org/arbeitshoehe-berechnen", title: "Arbeitshöhe berechnen" });

  const diagramId = idOf(
    await callTool(api, key, "create_diagram", {
      project,
      topic: "heizung",
      title: "Ablauf Heizungswartung",
      kind: "MERMAID",
      content: "flowchart LR\n  A[Termin vereinbaren] --> B[Wartung durch Fachbetrieb]\n  B --> C{Mängel?}\n  C -- ja --> D[Angebot einholen]\n  C -- nein --> E[Protokoll ablegen]\n  D --> E",
    }),
  );
  await callTool(api, key, "create_diagram", {
    project,
    topic: "garten",
    title: "Gartenjahr",
    kind: "MERMAID",
    content: "gantt\n  dateFormat YYYY-MM-DD\n  title Gartenjahr\n  section Hochbeet\n  Aussaat      :2027-03-15, 45d\n  Ernte        :2027-05-01, 120d\n  section Rasen\n  Vertikutieren :2027-04-01, 7d",
  });

  const thermeNote = `Die Therme wird **einmal im Jahr** im Herbst gewartet. Den Termin früh vereinbaren, ab Oktober sind die Betriebe ausgebucht.

Freitag 10 Uhr Wartungstermin mit dem Fachbetrieb.

- [ ] Schornsteinfeger anrufen @morgen
- [ ] Heizkörper entlüften @ben

## Ablauf

\`\`\`mermaid
flowchart LR
  A[Termin vereinbaren] --> B[Wartung]
  B --> C{Mängel?}
  C -- ja --> D[Angebot einholen]
  C -- nein --> E[Protokoll ablegen]
\`\`\`

## Unterlagen

- [Wartungsvertrag.pdf](/verweis/datei/${pdfId})
- [Bedienungsanleitung Gastherme](/verweis/link/${manualId})
- [Ablauf Heizungswartung](/verweis/grafik/${diagramId})

## Druck prüfen

| Wert | Soll |
|---|---|
| Anlagendruck kalt | 1,5 bis 2,0 bar |
| Vorlauftemperatur | höchstens 55 °C |
`;
  const thermeId = idOf(await callTool(api, key, "create_note", { project, topic: "heizung", title: "Wartung Gastherme", content: thermeNote, tags: ["Wartung", "Jahrestermine"] }));
  const plantId = idOf(await callTool(api, key, "create_note", { project, topic: "garten", title: "Pflanzplan Hochbeet", content: PLANT_NOTE, tags: ["Hochbeet"] }));
  await callTool(api, key, "create_note", { project, topic: "garten", title: "Bewässerung", content: WATER_NOTE, tags: ["Winter"] });
  // Eine Checkliste (wird unten über „Mehr“ umgestellt): Kästchen, die keine Aufgaben sind.
  const shedId = idOf(await callTool(api, key, "create_note", { project, topic: "garten", title: "Gartenhaus winterfest", content: SHED_NOTE, tags: ["Winter"] }));
  // Eine Aufgabe für heute und eine überfällige, damit Übersicht und Aufgaben beides zeigen.
  // Hier in der Küche: Die Notiz wird unten archiviert, „mobil-ruhig“ zeigt dann nur „Wieder da“.
  await callTool(api, key, "create_note", {
    project,
    topic: "kueche",
    title: "Ideen für die neue Küche",
    content: `- Hochschrank für den Backofen\n- Steckdosen in der Insel\n- Licht unter den Oberschränken\n\n## Zu erledigen\n\n- [ ] Angebot vom Küchenstudio prüfen @heute\n- [ ] Fliesenmuster zurückgeben @morgen\n`,
  });
  // „morgen“ von vorgestern geschrieben: seit gestern überfällig (über die Oberfläche nicht herstellbar).
  await withDb((c) => c.query(`UPDATE "Task" SET "dueDate" = $1::date WHERE "text" LIKE 'Fliesenmuster%'`, [berlinDay(-1)]));
  await callTool(api, key, "send_to_devices", { text: "Einkaufsliste Baumarkt: Tropfschlauch 25 m, Kabelbinder, Blumenerde 3 Sack" });
  await api.dispose();

  // Warten, bis der Worker alles eingelesen hat (Suche, Indexstatus).
  for (const topic of ["heizung", "garten"]) {
    await page.goto(`${projectUrl}/topics/${topic}/notizen`);
    await expect(page.getByTestId("index-status").first()).toHaveAttribute("data-state", "INDEXED", { timeout: 120_000 });
    await page.goto(`${projectUrl}/topics/${topic}/dateien`);
    await expect(page.getByTestId("index-status").first()).toHaveAttribute("data-state", "INDEXED", { timeout: 120_000 });
  }

  // „Gartenhaus winterfest“ als Checkliste führen (Menü „Mehr“): Die Kästchen
  // fehlen dann in den Aufgaben, dort steht „… aus Checklisten ausgeblendet“.
  await page.goto(`${projectUrl}/topics/garten/notizen/${shedId}`);
  await openMoreMenu(page);
  await page.getByTestId("content-more").getByRole("button", { name: "Als Checkliste führen" }).click();
  await expect(page.getByTestId("checklist-badge")).toBeVisible();

  // Farben verteilt die App selbst (seltenste zuerst); eine von Hand gewählt.
  await page.goto("/projekte/fotos/profil");
  await page.getByTestId("project-color-field").getByRole("radio", { name: "Graublau" }).check({ force: true });
  await untilSaved(page, () => page.getByRole("button", { name: "Speichern" }).click());
  await expect(page.getByTestId("project-color-field").getByRole("radio", { name: "Graublau" })).toBeChecked();
  await page.goto(projectUrl);
  await page.getByTestId("project-pin").click();
  await expect(page.getByTestId("project-pin")).toHaveAttribute("aria-pressed", "true");

  // Symbole je Projekt (Fotos bleibt ohne — dort steht der Anfangsbuchstabe).
  for (const [name, icon] of [
    ["Haus & Garten", "Haus"],
    ["Rezepte", "Küche"],
    ["Urlaub 2027", "Reise"],
    ["Familie", "Familie"],
    ["Arbeit", "Arbeit"],
    ["Spaßprojekte", "Spiele"],
  ] as const) {
    const href = await page.getByTestId("sidebar").getByTestId("sidebar-projects").getByTestId("sidebar-project").filter({ hasText: name }).getByRole("link").first().getAttribute("href");
    await page.goto(`${href}/profil`);
    await page.getByTestId("project-icon-field").getByRole("radio", { name: icon, exact: true }).check({ force: true });
    await untilSaved(page, () => page.getByRole("button", { name: "Speichern" }).click());
    await expect(page.getByTestId("project-icon-field").getByRole("radio", { name: icon, exact: true })).toBeChecked();
  }

  // Ben schreibt etwas in „Garten“ → Punkt „Neues“ in Annas Seitenleiste.
  {
    const ben = await browser.newContext({ baseURL, viewport: { width: 1280, height: 860 }, colorScheme: "light", locale: "de-DE", timezoneId: "Europe/Berlin" });
    const b = await ben.newPage();
    await devLogin(b, BEN);
    await expect(b).toHaveURL(HOME_URL);
    await b.locator("#quick-note-content").fill("Kompost umsetzen, bevor der Frost kommt.");
    await b.locator("#quick-note-title").fill("Kompost im Herbst");
    await pickPlace(b, "Ablegen in", "Haus & Garten", "Garten");
    await b.getByRole("button", { name: "Notiz anlegen" }).click();
    await expect(b.getByTestId("quick-note-done")).toBeVisible();
    await ben.close();
  }

  // --- Bilder (Desktop) ---------------------------------------------------
  await page.goto("/");
  await expect(page.getByTestId("recent-item").first()).toBeVisible();
  await expect(page.getByTestId("sidebar").getByTestId("new-dot").first()).toBeVisible();
  await shot(page, "uebersicht");

  // Schmale Leiste: nur der linke Rand; danach wieder aufklappen (Cookie).
  await page.getByTestId("sidebar-toggle").click();
  await expect(page.getByTestId("sidebar")).toHaveAttribute("data-collapsed", "1");
  await clipShot(page, "leiste-schmal", { x: 0, y: 0, width: 420, height: 560 });
  await page.getByTestId("sidebar-toggle").click();
  await expect(page.getByTestId("sidebar")).toHaveAttribute("data-collapsed", "0");

  await page.goto(projectUrl);
  await expect(page.getByTestId("project-title")).toHaveText("Haus & Garten");
  await shot(page, "projekt-uebersicht");
  // Einstellungen auf eigenen Unterseiten (Abschnittsleiste links).
  await page.goto(`${projectUrl}/profil`);
  await expect(page.getByTestId("settings-title")).toHaveText("Profil");
  await shot(page, "projekt-einstellungen", undefined, true);
  await shot(page, "projekt-symbol", page.getByTestId("project-icon-field"));

  // Seitenleiste mit Farben und Symbolen (nur der linke Rand).
  await clipShot(page, "seitenleiste-symbole", { x: 0, y: 0, width: 300, height: 860 });

  // Schnellwechsler (Strg+K) mit Projekten, Topics und Titeltreffern.
  await page.goto("/");
  await page.locator("main h1").first().click();
  await page.keyboard.press("Control+k");
  await page.getByRole("combobox", { name: "Suchen oder springen" }).fill("garten");
  await expect(page.getByRole("group", { name: "Inhalte" })).toBeVisible();
  await shot(page, "schnellwechsler");
  await page.keyboard.press("Escape");

  // Einstellungen: gruppierte Leiste, Navigation mit Schaltern (hell und dunkel).
  await page.goto("/einstellungen/navigation");
  await expect(page.getByRole("switch", { name: "Transfer" })).toBeVisible();
  await shot(page, "einstellungen-navigation", undefined, true);
  await page.emulateMedia({ colorScheme: "dark" });
  await page.reload();
  await expect(page.getByRole("switch", { name: "Transfer" })).toBeVisible();
  await shot(page, "einstellungen-navigation-dunkel", undefined, true);
  await page.emulateMedia({ colorScheme: "light" });
  await page.goto("/einstellungen/darstellung");
  await shot(page, "einstellungen-darstellung");
  await page.goto(`${projectUrl}/sicherung`);
  await expect(page.getByTestId("github-backup")).toBeVisible();
  await shot(page, "projekt-sicherung");

  // Notizen in drei Spalten: Baum, Notizen im Topic Heizung, die Notiz.
  await page.goto(`/notizen?ort=${project}/heizung&notiz=${thermeId}`);
  await expect(page.getByTestId("note-title")).toHaveText("Wartung Gastherme");
  await expect(page.getByTestId("markdown-mermaid")).toHaveAttribute("data-state", "ok");
  await shot(page, "notizen-spalten");
  await page.emulateMedia({ colorScheme: "dark" });
  await page.reload();
  await expect(page.getByTestId("markdown-mermaid")).toHaveAttribute("data-state", "ok");
  await shot(page, "notizen-spalten-dunkel");
  await page.emulateMedia({ colorScheme: "light" });

  await page.goto(`${projectUrl}/aufgaben`);
  await expect(page.getByTestId("task-item").first()).toBeVisible();
  await expect(page.getByTestId("tasks-checklists")).toContainText("aus Checklisten ausgeblendet");
  await shot(page, "aufgaben");

  // Die Checkliste selbst: Etikett neben dem Titel, im Menü „Mehr“ der Abschnitt „Checkliste“.
  await page.goto(`${projectUrl}/topics/garten/notizen/${shedId}`);
  await expect(page.getByTestId("checklist-badge")).toBeVisible();
  await openMoreMenu(page);
  await expect(page.getByTestId("checklist-explain")).toBeVisible();
  // Breiter als sonst, damit das offene Menü das Etikett neben dem Titel nicht
  // verdeckt, und höher, damit das Menü ohne Scrollen ganz zu sehen ist.
  const normalSize = page.viewportSize()!;
  await page.setViewportSize({ width: 1440, height: 1210 });
  await shot(page, "notiz-checkliste");
  await page.setViewportSize(normalSize);
  await page.keyboard.press("Escape");

  const heizung = `${projectUrl}/topics/heizung`;
  await page.goto(`${heizung}/notizen/${thermeId}`);
  await expect(page.getByTestId("markdown-mermaid")).toHaveAttribute("data-state", "ok");
  await shot(page, "notiz-ansicht", undefined, true);

  // Menü „Mehr“ (Suchindex, Teilen, Später wieder zeigen, Verschieben,
  // Checkliste, Archiv, Löschen). Öffentliche Links nur für dieses Bild an,
  // damit der Abschnitt wie im Alltag aussieht und nicht wie der Admin-Hinweis.
  await setPublicSharing(page, true);
  await page.goto(`${heizung}/notizen/${thermeId}`);
  await expect(page.getByTestId("markdown-mermaid")).toHaveAttribute("data-state", "ok");
  await moreMenuShot(page, "notiz-mehr");
  await setPublicSharing(page, false);
  await page.goto(`${heizung}/notizen/${thermeId}`);
  await expect(page.getByTestId("markdown-mermaid")).toHaveAttribute("data-state", "ok");
  await openMoreMenu(page);
  // Ortswahl beim Verschieben: Suchfeld, Treffer hervorgehoben, Baum.
  {
    await page.getByTestId("move-note-target-button").click();
    await page.getByTestId("move-note-target-search").fill("gar");
    await expect(page.getByTestId("move-note-target-tree").getByTestId("picker-place").first()).toBeVisible();
    const button = (await page.getByTestId("move-note-target-button").boundingBox())!;
    const panel = (await page.getByTestId("move-note-target-panel").boundingBox())!;
    const x = Math.max(0, Math.min(button.x, panel.x) - 16);
    await clipShot(page, "ortswahl", { x, y: Math.max(0, button.y - 36), width: Math.min(1280 - x, Math.max(button.width, panel.width) + 32), height: panel.y + panel.height - button.y + 52 });
    await page.keyboard.press("Escape");
  }
  await page.keyboard.press("Escape");

  // Konto-Menü unten in der Seitenleiste (Einstellungen, Hilfe, Verwaltung, Abmelden), öffnet nach oben.
  await openAccountMenu(page);
  {
    const panel = (await page.getByTestId("account-menu").locator("summary + div").boundingBox())!;
    const button = (await page.getByTestId("account-menu").locator("summary").boundingBox())!;
    const y = Math.max(0, panel.y - 24);
    await clipShot(page, "konto-menue", { x: 0, y, width: Math.min(1280, panel.x + panel.width + 40), height: button.y + button.height + 12 - y });
  }
  await page.keyboard.press("Escape");

  // Terminvorschläge oben in der Notiz (aufgeklappt) und das Fenster „Termin eintragen“.
  await expand(page, "date-suggestions");
  await expect(page.getByTestId("date-suggestion").first()).toBeVisible();
  {
    // Bereich der Hinweise mit etwas Rand (der Knopf „Kein Termin“ steht ganz rechts).
    // Über clipShot, damit auch dieses Bild DOKU_BILDER beachtet.
    const box = (await page.getByTestId("date-suggestions").boundingBox())!;
    await clipShot(page, "termin-vorschlag", { x: Math.max(0, box.x - 16), y: Math.max(0, box.y - 12), width: Math.min(1280, box.width + 80), height: box.height + 24 });
  }
  await page.getByTestId("date-suggestion").filter({ hasText: "Wartungstermin" }).getByTestId("calendar-open").click();
  const dialog = page.getByTestId("calendar-dialog").filter({ visible: true });
  await expect(dialog).toBeVisible();
  await shot(page, "termin-dialog", dialog);
  await page.keyboard.press("Escape");
  await page.reload();

  // Stichworte unter dem Titel, „+ Stichwort“ geöffnet: Vorschläge, die häufigsten zuerst.
  {
    const tags = page.getByTestId("note-tags");
    await expect(tags.getByTestId("tag-chip")).toHaveText(["Jahrestermine", "Wartung"]);
    await tags.getByTestId("tag-add-open").click();
    await expect(tags.getByTestId("tag-add-panel")).toBeVisible();
    await expect(tags.getByTestId("tag-suggestion").first()).toBeVisible();
    const title = (await page.getByTestId("note-title").boundingBox())!;
    const panel = (await tags.boundingBox())!;
    const x = Math.max(0, title.x - 16);
    // Oben knapp unter den Knöpfen „Bearbeiten“ usw. ansetzen, die sonst angeschnitten im Bild stünden.
    await clipShot(page, "notiz-stichworte", { x, y: Math.max(0, title.y - 4), width: Math.min(1280 - x, panel.width + 32), height: panel.y + panel.height - title.y + 16 });
    await tags.getByRole("button", { name: "Fertig" }).click();
  }

  await page.goto(`${heizung}/notizen/${thermeId}/bearbeiten`);
  await noteSource(page);
  const split = page.getByRole("button", { name: "Geteilt", exact: true });
  if (await split.isVisible()) await split.click();
  await expect(page.getByTestId("note-preview").getByTestId("markdown-mermaid")).toHaveAttribute("data-state", "ok");
  await page.getByTestId("note-editor-source").locator(".cm-scroller").evaluate((el) => el.scrollTo(0, 0));
  await page.waitForTimeout(500);
  await shot(page, "notiz-editor");

  await page.getByRole("button", { name: "Verweis einfügen" }).click();
  const picker = page.getByTestId("reference-picker");
  await picker.getByLabel("Notiz, Datei, Link oder Grafik suchen").fill("Wart");
  await expect(picker.getByTestId("reference-hit").first()).toBeVisible();
  await shot(page, "verweis-einfuegen");
  await page.keyboard.press("Escape");

  await page.goto(`${heizung}/dateien`);
  await expect(page.getByTestId("file-row-Wartungsvertrag.pdf")).toBeVisible();
  await shot(page, "dateien");

  await page.getByTestId("file-row-Wartungsvertrag.pdf").getByRole("link").first().click();
  await expect(page.getByTestId("pdf-page-1").locator("canvas")).toBeVisible();
  await shot(page, "pdf-betrachter");

  await page.goto(`${projectUrl}/topics/garten/links`);
  await expect(page.getByTestId("bookmark-item").first()).toBeVisible();
  await shot(page, "links");

  await page.goto(`${heizung}/grafiken/${diagramId}`);
  await expect(page.getByTestId("mermaid-preview")).toBeVisible();
  await shot(page, "grafik-mermaid");

  await page.goto(`/suche?q=${encodeURIComponent("Wann muss die Therme gewartet werden?")}`);
  await expect(page.getByTestId("search-hit").first()).toBeVisible();
  await shot(page, "suche");

  await page.goto("/transfer");
  await expect(page.getByTestId("realtime-status")).toHaveAttribute("data-state", "open");
  await page.getByTestId("transfer-text").fill("Code fürs Gartentor: 4711");
  await page.getByRole("button", { name: "Text ablegen" }).click();
  await expect(page.getByTestId("drop-item")).toHaveCount(2);
  await shot(page, "transfer");

  // Ein widerrufener Key, damit das Bild auch „Inaktive Keys“ zeigt.
  await page.goto("/einstellungen/api-keys");
  await page.getByLabel("Name", { exact: true }).fill("Altes Tablet");
  await page.getByLabel("Zugriff auf Projekt Haus & Garten").selectOption("READ");
  await page.getByRole("button", { name: "Key anlegen" }).click();
  await expect(page.getByTestId("new-api-key")).toBeVisible();
  await page.getByTestId("api-key-Altes Tablet").getByRole("button", { name: "Widerrufen" }).click();
  await expect(page.getByTestId("inactive-api-keys")).toBeVisible();

  await page.goto("/einstellungen/api-keys");
  await expect(page.getByTestId("mcp-connect")).toBeVisible();
  await shot(page, "api-keys");
  await shot(page, "ki-verbinden", page.getByTestId("mcp-connect"));

  // ABAP-Ansicht: erfundenes abapGit-Projekt mit tiefer Paketstruktur, per ZIP-Import über die Oberfläche.
  await page.goto(`${projectUrl}/repos`);
  const zipForm = page.getByTestId("zip-import");
  await zipForm.locator("summary").click();
  await zipForm.getByLabel("ZIP-Datei").setInputFiles({ name: "zdemo-haustechnik.zip", mimeType: "application/zip", buffer: await zipFiles(deepAbapProject("FULL")) });
  await zipForm.getByRole("button", { name: "ZIP importieren" }).click();
  await expect(page.getByTestId("import-summary")).toBeVisible();
  await page.goto(`${projectUrl}/repos/zdemo-haustechnik/abap?paket=${encodeURIComponent("src/zdemo_core/zdemo_core_model")}`);
  await expect(page.getByTestId("abap-objects")).toBeVisible();
  await shot(page, "abap-paketbaum");

  // Erinnerungen: Push auf diesem Gerät eingeschaltet. Eigener Browser in der
  // vollen Chromium-Fassung (die Headless-Shell verweigert Mitteilungen immer),
  // das Abo kommt vom Schein-Push-Dienst (e2e/support/push.ts).
  {
    const full = await chromium.launch({ channel: "chromium", args: ["--lang=de-DE"] });
    const ctx = await full.newContext({ baseURL, locale: "de-DE", timezoneId: "Europe/Berlin", colorScheme: "light", viewport: { width: 1280, height: 860 }, permissions: ["notifications"] });
    const p = await ctx.newPage();
    await devLogin(p, process.env.E2E_ADMIN_EMAIL ?? "anna@example.org");
    await expect(p).toHaveURL(HOME_URL);
    await stubPushManager(p, await fakeSubscription());
    await p.goto("/einstellungen/erinnerungen");
    await p.waitForFunction(async () => Boolean(await navigator.serviceWorker.getRegistration("/").then((r) => r?.active)), undefined, { timeout: 20_000 });
    await p.reload();
    await p.getByTestId("push-switch").click();
    await expect(p.getByTestId("reminder-device-item")).toHaveCount(1);
    await p.reload();
    await expect(p.getByTestId("push-on")).toBeVisible();
    // Der Schein-Dienst läuft lokal; eine echte Installation zeigt den Push-Dienst des Browsers.
    await p.getByTestId("reminder-device-item").evaluate((el) => {
      const w = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
      for (let n = w.nextNode(); n; n = w.nextNode()) if (n.nodeValue?.includes("127.0.0.1")) n.nodeValue = n.nodeValue.replace("127.0.0.1", "fcm.googleapis.com");
    });
    await shot(p, "erinnerungen", undefined, true);
    await full.close();
  }

  await page.goto(`${projectUrl}/mitglieder`);
  await shot(page, "mitglieder");

  await page.goto("/verwaltung");
  await shot(page, "verwaltung");

  await page.goto("/verwaltung/benutzer");
  await expect(page.getByTestId(`user-${BEN}`)).toBeVisible();
  // Eine gesperrte Person, damit die eingeklappte Zeile „Gesperrte Nutzer“ im Bild ist.
  await inviteUser(page, "dora@example.org");
  await page.getByTestId("user-dora@example.org").getByRole("button", { name: "Sperren" }).click();
  await expect(page.getByTestId("blocked-users")).toBeVisible();
  await expand(page, "blocked-users");
  await shot(page, "benutzerverwaltung", undefined, true);

  // Ben soll die Küche nicht sehen: Abweichung auf seiner Detailseite.
  await page.getByTestId(`user-${BEN}`).getByTestId("user-detail-link").click();
  const haus = page.getByTestId(`assignment-project-${project}`);
  await haus.locator("summary").click();
  const kueche = haus.getByTestId("assignment-topic-kueche");
  await kueche.getByLabel("Rolle im Topic Küche").selectOption("NONE");
  await kueche.getByRole("button", { name: "Speichern" }).click();
  await expect(kueche.getByTestId("topic-effective")).toHaveText("Wirksam: Kein Zugriff – eigene Topic-Rolle");
  // Nach „Speichern“ ist die Seite gescrollt; im Ganzseitenbild stünden Leisten sonst versetzt.
  await page.evaluate(() => window.scrollTo(0, 0));
  await shot(page, "benutzer-rechte", undefined, true);

  // --- KI-Auswertung (Schein-Server scripts/llm-fake.mjs, nur im E2E-Lauf) ---
  const fake = process.env.LLM_FAKE_URL;
  if (fake) {
    const fakeHost = new URL(fake).host;
    /** Adresse des Schein-Servers wie ein Rechner im Heimnetz zeigen. */
    const maskFake = () => page.evaluate((h) => {
      const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
      for (let n = walker.nextNode(); n; n = walker.nextNode()) if (n.nodeValue?.includes(h)) n.nodeValue = n.nodeValue.split(h).join("rechner.lan:11434");
    }, fakeHost);
    await page.goto("/verwaltung/ki");
    const box = page.getByTestId("llm-new");
    await box.getByLabel("Name").fill("Arbeitsrechner (Ollama)");
    await box.getByLabel("Adresse").fill(`${fake}/doku/v1`);
    await box.getByLabel("Modell", { exact: true }).fill("llama3.2");
    await box.getByRole("button", { name: "Endpunkt anlegen" }).click();
    const card = page.locator('[data-testid=llm-endpoint][data-name="Arbeitsrechner (Ollama)"]');
    await card.getByRole("button", { name: "Verbindung testen" }).click();
    await expect(card.getByRole("status").filter({ hasText: "Verbindung" })).toBeVisible();
    await page.reload();
    await maskFake();
    await shot(page, "ki-endpunkte", card);

    await page.goto(`${projectUrl}/topics/heizung/ki`);
    const settings = page.getByTestId("llm-place-settings");
    await settings.getByTestId("llm-place-mode").selectOption({ label: "Arbeitsrechner (Ollama) — im eigenen Netz" });
    await settings.getByRole("button", { name: "Speichern" }).click();
    await expect(settings.getByRole("status")).toContainText("Gespeichert");
    await shot(page, "ki-ort", settings);

    // Kurzfassung: Das Einschalten reiht den Bestand ein (ein Job je 5 s).
    await expect(async () => {
      await page.goto(`${heizung}/notizen/${thermeId}`);
      await expect(page.getByTestId("llm-summary")).toHaveAttribute("data-state", "done", { timeout: 2000 });
    }).toPass({ timeout: 120_000 });
    await shot(page, "ki-kurzfassung", page.getByTestId("llm-summary"));

    await page.goto(`/suche?q=${encodeURIComponent("Wann muss die Therme gewartet werden?")}`);
    await page.getByTestId("llm-answer-start").click();
    await expect(page.getByTestId("llm-answer")).toHaveAttribute("data-state", "done", { timeout: 30_000 });
    await shot(page, "ki-antwort", page.getByTestId("llm-answer"));
  }

  // --- Bilder (Handy) -----------------------------------------------------
  const phoneOptions = {
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: 2,
    isMobile: true,
    hasTouch: true,
    colorScheme: "light",
    locale: "de-DE",
    timezoneId: "Europe/Berlin",
    userAgent:
      "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Mobile Safari/537.36",
  } satisfies BrowserContextOptions;
  const mobile = await browser.newContext(phoneOptions);
  const phone = await mobile.newPage();
  await devLogin(phone, process.env.E2E_ADMIN_EMAIL ?? "anna@example.org");
  await expect(phone).toHaveURL(HOME_URL);
  await shot(phone, "mobil-uebersicht");
  await phone.getByTestId("drawer-open").tap();
  await expect(phone.getByTestId("drawer")).toBeVisible();
  await phone.getByTestId("drawer").getByTestId("sidebar-project").filter({ hasText: "Haus & Garten" }).getByTestId("sidebar-expand").tap();
  await shot(phone, "mobil-schublade");
  await phone.keyboard.press("Escape");
  await phone.goto(`${heizung}/notizen/${thermeId}`);
  await expect(phone.getByTestId("markdown-mermaid")).toHaveAttribute("data-state", "ok");
  // Ortswahl am Handy: Vollbild-Blatt, erst Projekte, dann ihre Orte.
  await openMoreMenu(phone);
  await phone.getByTestId("move-note-target-button").tap();
  await expect(phone.getByTestId("move-note-target-panel")).toBeVisible();
  await shot(phone, "mobil-ortswahl");
  await phone.getByTestId("move-note-target-panel").getByRole("button", { name: "Schließen" }).tap();
  // Notizen am Handy: eine Ebene nach der anderen.
  await phone.getByTestId("bottom-nav").getByRole("link", { name: "Notizen" }).tap();
  await expect(phone.getByTestId("notes-column-tree")).toBeVisible();
  await shot(phone, "mobil-notizen-baum");
  // Ohne gewählten Ort sind alle Projekte zugeklappt.
  await phone.getByTestId("note-tree").locator(`[data-slug="${project}"] summary`).tap();
  await phone.getByTestId("note-tree").locator(`[data-testid=tree-place][data-ort="${project}/garten"]`).tap();
  await expect(phone.getByTestId("notes-column-list")).toBeVisible();
  await shot(phone, "mobil-notizen-liste");
  await phone.getByTestId("note-browser-item").filter({ hasText: "Pflanzplan Hochbeet" }).tap();
  await expect(phone.getByTestId("note-title")).toHaveText("Pflanzplan Hochbeet");
  await shot(phone, "mobil-notizen-notiz");
  // Stichwort-Seite am Handy: alles zu „Wartung“ — Notiz, Link und Datei aus „Heizung“.
  await phone.goto("/stichworte");
  await phone.getByTestId("tags-list-item").filter({ hasText: "Wartung" }).tap({ timeout: 20_000 });
  await expect(phone.getByTestId("tag-title")).toHaveText("Wartung");
  await expect(phone.getByTestId("tag-item")).toHaveCount(3);
  await shot(phone, "mobil-stichwort");
  await phone.goBack();
  await phone.goBack();
  // „+ Eintrag“ unter der Aufgabenliste: Text getippt, noch nicht hinzugefügt
  // (die Notiz bleibt unverändert, sie erscheint später noch geteilt).
  {
    const add = phone.getByTestId("task-list-add");
    await add.getByTestId("task-list-add-input").fill("Saatgut nachkaufen");
    await expect(add.getByTestId("task-list-add-submit")).toBeVisible();
    await phone.getByRole("heading", { name: "Zu erledigen" }).scrollIntoViewIfNeeded();
    const top = (await phone.getByRole("heading", { name: "Zu erledigen" }).boundingBox())!;
    const bottom = (await phone.getByTestId("task-archive-summary").boundingBox())!;
    await clipShot(phone, "mobil-eintrag", { x: 0, y: Math.max(0, top.y - 12), width: 390, height: bottom.y + bottom.height - top.y + 24 });
  }
  // Editor am Handy: kleiner Kopf, Ansicht, Speicherstand und „Fertig“ in einer Zeile (nichts geändert).
  await phone.goto(`${projectUrl}/topics/garten/notizen/${plantId}/bearbeiten`);
  await noteSource(phone);
  await expect(phone.getByRole("button", { name: "Fertig", exact: true })).toBeVisible();
  await shot(phone, "mobil-editor");
  await phone.goto(`${projectUrl}/topics/garten/notizen/${plantId}`);
  // „Neu“ unten: Schnelleingabe, umgestellt auf „Aufgabe“.
  await phone.getByTestId("bottom-nav").getByRole("link", { name: "Neu" }).tap();
  await expect(phone.getByTestId("quick-note")).toBeVisible();
  await phone.getByTestId("quick-kind").getByText("Aufgabe", { exact: true }).tap();
  await phone.locator("#quick-note-content").fill("Schornsteinfeger anrufen @morgen");
  await pickPlace(phone, "Ablegen in", "Haus & Garten", "Heizung");
  await expect(phone.getByRole("button", { name: "Aufgabe anlegen" })).toBeVisible();
  await shot(phone, "mobil-neu-aufgabe");
  await phone.goto(`${heizung}/dateien`);
  await phone.getByTestId("file-row-Wartungsvertrag.pdf").getByRole("link").first().click();
  await expect(phone.getByTestId("pdf-page-1").locator("canvas")).toBeVisible();
  // Kurzfassung und Erstauswertung stehen über dem Betrachter: Leiste des Betrachters nach oben holen.
  await phone.getByTestId("pdf-page-indicator").evaluate((el) => {
    el.scrollIntoView({ block: "start" });
    // Der Kopf haftet oben (ca. 60 px); etwas Luft, damit die ganze Leiste zu sehen ist.
    window.scrollBy(0, -110);
  });
  await shot(phone, "mobil-pdf");
  // Einstellungen am Handy: erst die gruppierte Liste.
  await phone.goto("/einstellungen");
  await expect(phone.getByTestId("settings-mobile-list")).toBeVisible();
  await shot(phone, "mobil-einstellungen");
  await mobile.close();

  // Öffentlich teilen: Funktion kurz einschalten, Link anlegen, Seite ohne Anmeldung.
  {
    await setPublicSharing(page, true);
    await page.goto(`${projectUrl}/topics/garten/notizen/${plantId}`);
    await openMoreMenu(page);
    await page.getByTestId("public-share-open").click();
    await page.getByRole("button", { name: "Link anlegen" }).click();
    const shareUrl = (await page.getByTestId("share-created").getByTestId("share-url").textContent())!;
    await shot(page, "teilen-dialog");
    const outside = await chromium.launch();
    const visitor = await (await outside.newContext({ viewport: { width: 1280, height: 860 } })).newPage();
    await visitor.goto(new URL(shareUrl).pathname.replace(/^/, new URL(page.url()).origin));
    await expect(visitor.getByTestId("public-share-title")).toBeVisible();
    await shot(visitor, "teilen-oeffentlich");

    // Datei und Grafik: derselbe Abschnitt in ihrem Menü „Mehr“.
    await page.goto(`${heizung}/dateien/${pdfId}`);
    await expect(page.getByTestId("pdf-page-1").locator("canvas")).toBeVisible();
    await moreMenuShot(page, "datei-teilen");
    await page.goto(`${heizung}/grafiken/${diagramId}`);
    await expect(page.getByTestId("mermaid-preview")).toBeVisible();
    // Das Menü ist kurz: ganze Seite, damit zu sehen ist, wo es steht.
    await openMoreMenu(page);
    await expect(page.getByTestId("public-share-open")).toBeVisible();
    await shot(page, "grafik-teilen");

    // Ganzes Topic „Heizung“ (Notiz, Link, Datei und Grafik): Einstieg unter
    // „Einstellungen“, Seite mit Warnhinweis, dann die Liste für Besucher.
    await page.goto(heizung);
    await page.getByTestId("section-teilen").filter({ visible: true }).click();
    await expect(page.getByTestId("share-warning")).toContainText("alles lesen, was in diesem Topic liegt");
    await shot(page, "topic-teilen");
    await page.getByRole("button", { name: "Link anlegen" }).click();
    const topicShare = (await page.getByTestId("share-created").getByTestId("share-url").textContent())!;
    await visitor.goto(new URL(page.url()).origin + new URL(topicShare).pathname);
    await expect(visitor.getByTestId("public-share-title")).toHaveText("Heizung");
    await shot(visitor, "topic-oeffentlich");
    await outside.close();

    // Hinweis am Formular, hier beim Speichern eines Links (nichts angelegt).
    await page.goto(`${heizung}/links`);
    await expand(page, "new-bookmark");
    await expect(page.getByTestId("public-topic-notice").filter({ visible: true })).toBeVisible();
    await page.locator("#bookmark-url").fill("https://example.org/therme/ersatzteile");
    await shot(page, "topic-hinweis");
    await setPublicSharing(page, false);
  }

  // Archivieren und Ausblenden — am Ende, damit die übrigen Bilder alle Projekte zeigen.
  const urlaub = await page.getByTestId("sidebar").getByTestId("sidebar-project").filter({ hasText: "Urlaub 2027" }).getByRole("link").first().getAttribute("href");
  await page.goto(`${urlaub}/profil`);
  await page.getByTestId("project-archive").getByRole("button", { name: "Archivieren" }).click();
  await expect(page.getByTestId("archived-notice")).toBeVisible();
  await page.goto(urlaub!);
  await shot(page, "projekt-archiviert");
  const spass = await page.getByTestId("sidebar").getByTestId("sidebar-project").filter({ hasText: "Spaßprojekte" }).getByRole("link").first().getAttribute("href");
  await page.goto(spass!);
  await page.getByTestId("project-hide").click();
  await expect(page.getByTestId("project-hide")).toHaveAttribute("aria-pressed", "true");
  await page.goto("/projekte");
  await page.getByTestId("project-archive-section").locator("summary").click();
  await page.getByTestId("project-hidden-section").locator("summary").click();
  await shot(page, "projekte-archiv", undefined, true);

  // Schnelleingang — ganz am Ende, weil ein fester Eingang die Schnelleingabe
  // der übrigen Bilder verändert und das Topic „Braindump“ dort fehlen soll.
  await page.goto(projectUrl);
  await createTopic(page, "Braindump");
  await page.goto("/einstellungen/eingang");
  await pickPlace(page, "Ort", "Haus & Garten", "Braindump");
  await page.getByRole("button", { name: "Als Eingang speichern" }).click();
  await expect(page.getByTestId("capture-current")).toContainText("Haus & Garten › Braindump");
  await expect(page.getByTestId("inbox-review")).toBeVisible();
  await shot(page, "einstellungen-schnelleingang");
  {
    const ctx = await browser.newContext(phoneOptions);
    const p = await ctx.newPage();
    await devLogin(p, process.env.E2E_ADMIN_EMAIL ?? "anna@example.org");
    await expect(p).toHaveURL(HOME_URL);
    await p.getByTestId("bottom-nav").getByRole("link", { name: "Neu" }).tap();
    const form = p.getByTestId("quick-note");
    await expect(form.getByTestId("quick-note-inbox")).toContainText("Haus & Garten › Braindump");
    // Erst wenn das Textfeld den Fokus hat, ist „Neu“ fertig geladen; früher Getipptes ginge verloren.
    const text = form.locator("#quick-note-content");
    await expect(text).toBeFocused();
    await text.fill("Hochbeet mit Schneckenzaun?\nNachbarn fragen, wo sie ihren herhaben");
    await expect(text).toHaveValue(/Schneckenzaun/);
    await form.getByTestId("quick-note-wofuer").fill("Frühjahr");
    await expect(form.getByRole("button", { name: "Sichern" })).toBeVisible();
    await shot(p, "mobil-schnelleingang");
    await ctx.close();
  }

  // --- Wiedervorlage, Archiv, Auswahl, Eingang, Diktat, ruhige Startansicht ---
  // Ganz am Ende, weil sie Inhalte und Einstellungen verändern (Archiv,
  // gefüllter Eingang, „Wieder da“, ruhige Startansicht), die die übrigen
  // Bilder nicht zeigen sollen.

  // „Später wieder zeigen“ unter „Mehr“ an der Notiz „Bewässerung“; danach
  // auf heute gesetzt (dazu der Link), damit „Wieder da“ etwas zeigt.
  await page.goto(`${projectUrl}/topics/garten/notizen`);
  await page.getByTestId("note-row").filter({ hasText: "Bewässerung" }).getByRole("link").first().click();
  await expect(page.getByTestId("note-title")).toHaveText("Bewässerung");
  await openMoreMenu(page);
  {
    const form = page.getByTestId("content-more").getByTestId("resurface-form");
    await expect(form).toBeVisible();
    // Ab der Überschrift des Abschnitts (steht über der Erklärung), mittig im Bild.
    const title = page.getByTestId("content-more").getByText("Später wieder zeigen", { exact: true }).first();
    await title.evaluate((el) => el.scrollIntoView({ block: "center" }));
    const panel = (await page.getByTestId("content-more").locator("summary + div").boundingBox())!;
    const heading = (await title.boundingBox())!;
    const box = (await form.boundingBox())!;
    const x = Math.max(0, panel.x - 16);
    const y = Math.max(0, heading.y - 12);
    await clipShot(page, "spaeter-wieder-zeigen", { x, y, width: Math.min(1280 - x, panel.width + 32), height: box.y + box.height - y + 16 });
    await form.getByTestId("resurface-input").fill("heute");
    await form.getByTestId("resurface-input").press("Enter");
    await expect(page.getByTestId("resurface-label")).toContainText("Wieder da");
  }
  await page.goto(`${heizung}/links/${manualId}`);
  await openMoreMenu(page);
  await page.getByTestId("content-more").getByTestId("resurface-form").getByTestId("resurface-input").fill("heute");
  await page.getByTestId("content-more").getByTestId("resurface-form").getByTestId("resurface-input").press("Enter");
  await expect(page.getByTestId("resurface-label")).toContainText("Wieder da");

  // Eine Notiz archivieren: Hinweis oben, kein „Bearbeiten“.
  await page.goto(`${projectUrl}/topics/kueche/notizen`);
  await page.getByTestId("note-row").filter({ hasText: "Ideen für die neue Küche" }).getByRole("link").first().click();
  await openMoreMenu(page);
  await page.getByTestId("archive-explain").waitFor();
  await page.getByRole("button", { name: "Archivieren", exact: true }).click();
  await expect(page.getByTestId("archived-entry-notice")).toBeVisible();
  await page.reload();
  await expect(page.getByTestId("archived-entry-notice")).toBeVisible();
  await shot(page, "notiz-archiviert");

  // Mehrere verschieben: Vorschau nach „Küche“ (Ben sieht die Küche nicht),
  // nur angesehen, nicht ausgeführt.
  await page.goto(`${projectUrl}/topics/garten/notizen`);
  await page.getByTestId("select-mode").click();
  await page.getByTestId("note-row").filter({ hasText: "Pflanzplan Hochbeet" }).click();
  await page.getByTestId("note-row").filter({ hasText: "Bewässerung" }).click();
  await page.getByTestId("bulk-move").click();
  {
    const panel = page.getByTestId("move-many-target-panel");
    await expect(panel).toBeVisible();
    await panel.getByRole("combobox").fill("Küche");
    await page.locator(`[data-testid="picker-place"][data-label=${JSON.stringify("Haus & Garten › Küche")}]`).first().click();
    await expect(page.getByTestId("move-many-summary")).toBeVisible();
    await expect(page.getByTestId("move-many-entry")).toHaveCount(2);
    await shot(page, "verschieben-vorschau", page.getByTestId("move-many-dialog").getByRole("dialog"));
    await page.getByTestId("move-many-dialog").getByRole("button", { name: "Abbrechen" }).click();
    await expect(page.getByTestId("move-many-dialog")).toHaveCount(0);
  }

  // Das Fundstück der ruhigen Ansicht ist mindestens zwei Wochen alt: eine Notiz zurückdatieren.
  await withDb((c) => c.query(`UPDATE "Note" SET "createdAt" = now() - interval '40 days' WHERE "id" = $1`, [plantId]));

  // Ruhige Startansicht einschalten (gilt für Anna, auch am Handy).
  await page.goto("/einstellungen/darstellung");
  await untilSaved(page, () => page.getByTestId("start-view-form").getByLabel("Ruhig").check());
  await expect(page.getByTestId("start-view-form").getByLabel("Ruhig")).toBeChecked();

  {
    const ctx = await browser.newContext(phoneOptions);
    const p = await ctx.newPage();
    await devLogin(p, process.env.E2E_ADMIN_EMAIL ?? "anna@example.org");
    await expect(p).toHaveURL(HOME_URL);
    await expect(p.getByTestId("calm-overview")).toBeVisible();
    {
      // Fenster so hoch, dass die Seite bis „Ganze Übersicht“ über der Leiste unten Platz hat.
      const last = (await p.getByRole("link", { name: "Ganze Übersicht" }).boundingBox())!;
      const nav = (await p.getByTestId("bottom-nav").boundingBox())!;
      await p.setViewportSize({ width: 390, height: Math.ceil(last.y + last.height + nav.height + 16) });
      await shot(p, "mobil-ruhig");
      await p.setViewportSize(phoneOptions.viewport);
    }

    // „Wieder da“ steht auf der ganzen Übersicht.
    await p.goto("/?ansicht=alles");
    const again = p.getByTestId("overview-resurface");
    await expect(again.getByTestId("resurface-item")).toHaveCount(2);
    await again.scrollIntoViewIfNeeded();
    {
      const box = (await again.boundingBox())!;
      await clipShot(p, "mobil-wieder-da", { x: 0, y: Math.max(0, box.y - 12), width: 390, height: box.height + 24 });
    }

    // Auswahlmodus mit Leiste unten.
    await p.goto(`${projectUrl}/topics/garten/notizen`);
    await p.getByTestId("select-mode").tap();
    await p.getByTestId("note-row").filter({ hasText: "Pflanzplan Hochbeet" }).tap();
    await p.getByTestId("note-row").filter({ hasText: "Bewässerung" }).tap();
    await expect(p.getByTestId("bulk-count")).toContainText("2");
    await shot(p, "mobil-auswahl");

    // Eingang durchsehen: drei Gedanken gesichert, einer gesichtet.
    for (const thought of ["Regenrinne vor dem Winter säubern", "Idee: Kräuterspirale am Hochbeet", "Nachbarn nach dem Vertikutierer fragen"]) {
      await p.goto("/?schnellnotiz=1");
      const form = p.getByTestId("quick-note");
      const text = form.locator("#quick-note-content");
      await expect(text).toBeFocused();
      await text.fill(thought);
      await form.getByRole("button", { name: "Sichern" }).tap();
      await expect(p.getByTestId("toast")).toContainText("Gesichert in");
    }
    await p.goto(`${projectUrl}/topics/braindump/notizen`);
    await expect(p.getByTestId("inbox-filter-new")).toHaveText("Neu (3)");
    await p.getByTestId("select-mode").tap();
    await p.getByTestId("note-row").filter({ hasText: "Regenrinne" }).tap();
    await p.getByTestId("bulk-reviewed").tap();
    await expect(p.getByTestId("toast")).toContainText("als gesichtet markiert");
    await p.goto(`${projectUrl}/topics/braindump/notizen`);
    await expect(p.getByTestId("inbox-filter-new")).toHaveText("Neu (2)");
    // Die Meldung von eben ist weg, bevor fotografiert wird.
    await expect(p.getByTestId("toast")).toHaveCount(0);
    await shot(p, "mobil-eingang-neu");
    await ctx.close();
  }

  // Diktat am Handy: Attrappe der Web Speech API (wie e2e/diktieren.spec.ts),
  // ein fertiger Satz und ein vorläufiger Rest.
  {
    const ctx = await browser.newContext(phoneOptions);
    await ctx.addInitScript(() => {
      type Handler = ((e?: unknown) => void) | null;
      // Laufende Sitzungen; gesteuert wird immer die letzte.
      const sessions: Array<{ onresult: Handler }> = [];
      class FakeRecognition {
        lang = "";
        continuous = false;
        interimResults = false;
        maxAlternatives = 1;
        onstart: Handler = null;
        onresult: Handler = null;
        onerror: Handler = null;
        onend: Handler = null;
        start() {
          sessions.push(this);
          setTimeout(() => this.onstart?.(), 0);
        }
        stop() {
          setTimeout(() => this.onend?.(), 0);
        }
        abort() {
          this.onend?.();
        }
      }
      const w = window as unknown as Record<string, unknown>;
      w.SpeechRecognition = FakeRecognition;
      w.webkitSpeechRecognition = FakeRecognition;
      w.__speak = (resultIndex: number, list: Array<{ t: string; f: boolean }>) => {
        const results = list.map((r) => Object.assign([{ transcript: r.t, confidence: r.f ? 0.9 : 0 }], { isFinal: r.f }));
        sessions[sessions.length - 1]?.onresult?.({ resultIndex, results });
      };
    });
    const p = await ctx.newPage();
    await devLogin(p, process.env.E2E_ADMIN_EMAIL ?? "anna@example.org");
    await expect(p).toHaveURL(HOME_URL);
    await p.goto("/?schnellnotiz=1");
    const form = p.getByTestId("quick-note");
    await form.getByTestId("dictation-start").tap();
    await expect(form.getByTestId("dictation-running")).toContainText("Diktat läuft");
    const speak = (i: number, list: Array<{ t: string; f: boolean }>) =>
      p.evaluate(([idx, l]) => (window as unknown as { __speak: (i: number, l: unknown) => void }).__speak(idx as number, l), [i, list] as const);
    await speak(0, [{ t: "Rasen im April vertikutieren", f: true }]);
    await speak(1, [{ t: "Rasen im April vertikutieren", f: true }, { t: "und danach nachsäen", f: false }]);
    await expect(form.locator("#quick-note-content")).toHaveValue(/vertikutieren und danach nachsäen/);
    await expect(form.getByTestId("dictation-state")).toContainText("erkennt");
    await shot(p, "mobil-diktat");
    await ctx.close();
  }

  // Aufgabe mit Anmerkung und verknüpftem Projekt, dazu der Rückverweis auf
  // dessen Übersicht. Ganz am Ende: neues Projekt und neue Notiz.
  await createProject(page, "Gartenhaus");
  const shedProjectUrl = page.url();
  {
    const later = await request.newContext({ baseURL });
    await callTool(later, key, "create_note", { project, topic: "garten", title: "Ideen für den Garten", content: "- [ ] Gartenhaus zum Büro ausbauen @anna\n- [ ] Kräuterspirale anlegen\n" });
    await later.dispose();
  }
  await page.goto(`${projectUrl}/topics/garten/aufgaben`);
  await page.getByTestId("task-item").filter({ hasText: "Gartenhaus zum Büro ausbauen" }).getByTestId("task-detail-link").click();
  await expect(page.getByTestId("task-detail-text")).toContainText("Gartenhaus zum Büro ausbauen");
  await page.getByTestId("remark-edit").click();
  await fillNote(page, "Soll **vor dem Winter** benutzbar sein.\n\n1. Wände dämmen\n2. Strom vom Haus herüberlegen\n3. Fenster nach Süden\n\nMaße und Kosten kommen ins eigene Projekt.");
  await page.getByTestId("remark-save").click();
  await expect(page.getByTestId("remark-editor")).toHaveCount(0);
  {
    const form = page.getByTestId("place-link-form");
    await pickPlace(form, "Projekt oder Topic", "Gartenhaus");
    await form.getByRole("button", { name: "Verknüpfen" }).click();
    await expect(page.getByTestId("place-link")).toHaveCount(1);
  }
  await page.reload();
  await shot(page, "aufgabe-anmerkung", undefined, true);
  await page.goto(shedProjectUrl);
  await expect(page.getByTestId("linked-tasks")).toContainText("Gartenhaus zum Büro ausbauen");
  await shot(page, "verknuepfte-aufgaben", page.getByTestId("linked-tasks"));

  // Datum ohne @: Vorschlag an der Aufgabe (Reiter „Aufgaben“ des Topics) und
  // alle auf einmal unter „Vorschläge“ der Seite „Aufgaben“.
  {
    const later = await request.newContext({ baseURL });
    await callTool(later, key, "create_note", {
      project,
      topic: "garten",
      title: "Frühjahr im Garten",
      content: "- [ ] Grüngut abholen lassen bis übermorgen\n- [ ] Rosen schneiden bis 1.3.\n- [ ] Rasen vertikutieren am 15.4.\n",
    });
    await later.dispose();
  }
  await page.goto(`${projectUrl}/topics/garten/aufgaben`);
  {
    const item = page.getByTestId("task-item").filter({ hasText: "Rosen schneiden" });
    await expect(item.getByTestId("due-suggestion-accept")).toBeVisible();
    await shot(page, "aufgabe-vorschlag", item);
  }
  await page.goto(`/aufgaben?projekt=${project}`);
  await page.getByTestId("tasks-suggestions-toggle").click();
  await expect(page.getByTestId("due-suggestion")).toHaveCount(3);
  await shot(page, "aufgaben-vorschlaege");

  // Blättern: viele Links direkt in der Datenbank (über die Oberfläche dauerte
  // es Minuten), im Bild das Ende der Liste mit der Seitenleiste darunter.
  const dishes = ["Kürbissuppe", "Kartoffelgratin", "Linseneintopf", "Pfannkuchen", "Nudelauflauf", "Gemüsecurry", "Flammkuchen", "Apfelkuchen", "Rührei", "Risotto", "Quiche", "Eintopf"];
  const extras = ["Ingwer", "Kräutern", "Lauch", "Pilzen", "Möhren", "Spinat", "Nüssen", "Zwiebeln", "Käse", "Paprika", "Tomaten", "Birnen", "Rosmarin", "Zimt", "Fenchel", "Bohnen", "Sellerie", "Mais", "Joghurt", "Honig"];
  const titles = extras.flatMap((e) => dishes.map((d) => `${d} mit ${e}`));
  const recipes = await page.getByTestId("sidebar").getByTestId("sidebar-project").filter({ hasText: "Rezepte" }).getByRole("link").first().getAttribute("href");
  await withDb(async (c) => {
    await c.query(
      `INSERT INTO "Bookmark" ("id", "projectId", "createdById", "url", "title", "createdAt", "updatedAt")
       SELECT 'doku' || substr(md5(p."id" || t.n), 1, 21), p."id", p."ownerId", 'https://example.org/rezepte/' || t.n, t.title,
              now() - t.n * interval '1 minute', now() - t.n * interval '1 minute'
       FROM "Project" p, unnest($2::text[]) WITH ORDINALITY AS t(title, n) WHERE p."slug" = $1`,
      [recipes!.split("/").pop(), titles],
    );
    // Ohne Job stünde sonst „noch nicht durchsuchbar“ an jeder Zeile.
    await c.query(`INSERT INTO "IndexStatus" ("sourceType", "sourceId", "state", "updatedAt") SELECT 'BOOKMARK', "id", 'INDEXED', now() FROM "Bookmark" WHERE "id" LIKE 'doku%'`);
  });
  await page.goto(`${recipes}/links?seite=2`);
  await expect(page.getByTestId("pager-current")).toHaveText("Seite 2 von 3");
  {
    await page.getByTestId("pager").scrollIntoViewIfNeeded();
    await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
    const row = (await page.getByTestId("bookmark-item").nth(-2).boundingBox())!;
    const pager = (await page.getByTestId("pager").boundingBox())!;
    const x = Math.max(0, pager.x - 16);
    await clipShot(page, "blaettern", { x, y: row.y - 8, width: Math.min(1280 - x, pager.width + 32), height: pager.y + pager.height - row.y + 24 });
  }
});
