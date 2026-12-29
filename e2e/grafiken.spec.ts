import { expect, test, type Page } from "@playwright/test";

import { acceptDialogs, createProject, inviteUser, loggedInPage, loginAsAdmin, uid, expand, untilSaved } from "./support/helpers";

/** Legt über die Übersicht eine Grafik an und landet im Editor; liefert dessen Adresse. */
async function createDiagram(page: Page, title: string, kind: "MERMAID" | "EXCALIDRAW", template?: string): Promise<string> {
  await page.getByRole("link", { name: "Grafiken", exact: true }).click();
  await expand(page, "new-diagram");
  await page.locator("#new-diagram-title").fill(title);
  await page.locator("#new-diagram-kind").selectOption(kind);
  if (template) await page.locator("#new-diagram-template").selectOption({ label: template });
  await page.getByRole("button", { name: "Grafik anlegen" }).click();
  await expect(page.getByTestId("diagram-heading")).toHaveText(title);
  return page.url();
}

/** Quelltext der Mermaid-Vorschau (SVG aus der Data-URL des <img>). */
async function previewSvg(page: Page): Promise<string> {
  const src = (await page.getByTestId("mermaid-preview").getAttribute("src")) ?? "";
  expect(src.startsWith("data:image/svg+xml")).toBe(true);
  return decodeURIComponent(src.slice(src.indexOf(",") + 1));
}

/** Sammelt Anfragen an fremde Hosts (CDN-Schriften u. ä.) und Skriptfehler der Seite. */
function trackForeignRequests(page: Page): string[] {
  const foreign: string[] = [];
  page.on("pageerror", (err) => foreign.push(`Seitenfehler: ${err.message}`));
  // Nur Anfragen, die wirklich beim fremden Host ankamen (eine Antwort haben).
  // Excalidraw nennt für jede Schrift eine CDN-Ausweichadresse; die blockiert
  // die CSP im Browser, sie verlässt ihn also nie (lib/csp.ts).
  page.on("response", (res) => {
    const req = res.request();
    const url = new URL(req.url());
    if (!["http:", "https:"].includes(url.protocol)) return;
    if (url.hostname !== "localhost" && url.hostname !== "127.0.0.1") foreign.push(req.url());
  });
  return foreign;
}

test("Mermaid: anlegen, ändern, Vorschau, Syntaxfehler, Version wiederherstellen", async ({ page }) => {
  acceptDialogs(page);
  const foreign = trackForeignRequests(page);
  await loginAsAdmin(page);
  await createProject(page, `E2E Mermaid ${uid()}`);
  await createDiagram(page, "Ablaufplan", "MERMAID", "Ablauf");

  // Vorschau ist ein gerendertes SVG (als Bild)
  await expect(page.getByTestId("mermaid-preview")).toBeVisible();
  expect(await previewSvg(page)).toMatch(/<svg[\s\S]*Start/);
  await expect(page.getByTestId("save-status")).toHaveText("Gespeichert (Version 1)");

  // Ansicht: nur Quelltext, nur Vorschau, beides
  const viewSwitch = page.getByTestId("mermaid-view");
  await viewSwitch.getByRole("button", { name: "Vorschau" }).click();
  await expect(page.getByTestId("mermaid-source")).toBeHidden();
  await expect(page.getByTestId("mermaid-preview")).toBeVisible();
  await viewSwitch.getByRole("button", { name: "Quelltext" }).click();
  await expect(page.getByTestId("mermaid-source")).toBeVisible();
  await expect(page.getByTestId("mermaid-preview")).toBeHidden();
  await viewSwitch.getByRole("button", { name: "Geteilt" }).click();
  await expect(page.getByTestId("mermaid-preview")).toBeVisible();

  // Ändern → Vorschau folgt
  const source = page.getByTestId("mermaid-source");
  await source.fill("flowchart LR\n  Alpha --> Beta");
  await expect(page.getByTestId("save-status")).toHaveText("Ungespeicherte Änderungen");
  await expect.poll(() => previewSvg(page)).toContain("Beta");

  // Syntaxfehler: Meldung, letzte gültige Vorschau bleibt
  await source.fill("flowchart LR\n  Alpha --> Beta\n  Gamma -->> ((");
  await expect(page.getByTestId("mermaid-error")).toBeVisible();
  expect(await previewSvg(page)).toContain("Beta");

  await source.fill("flowchart LR\n  Alpha --> Beta");
  await expect(page.getByTestId("mermaid-error")).toHaveCount(0);
  await page.getByRole("button", { name: "Speichern" }).click();
  await expect(page.getByTestId("save-status")).toHaveText("Gespeichert (Version 2)");
  await expect(page.getByTestId("version-2")).toBeVisible();

  // Version 1 ansehen und wiederherstellen
  await page.getByTestId("version-1").getByRole("link", { name: "Ansehen" }).click();
  await expect(page.getByTestId("version-banner")).toContainText("Ältere Version 1");
  await expect(source).toHaveValue(/Start/);
  await page.getByRole("button", { name: "Diese Version wiederherstellen" }).click();
  await expect(page.getByTestId("restored-message")).toHaveText("Wiederhergestellt als Version 3.");
  await expect(source).toHaveValue(/Start/);
  await expect(page.getByTestId("save-status")).toHaveText("Gespeichert (Version 3)");
  await expect(page.getByTestId("version-3")).toBeVisible();
  expect(await previewSvg(page)).toContain("Start");

  // Export als SVG und PNG
  for (const [button, file] of [
    ["Export SVG", "Ablaufplan.svg"],
    ["Export PNG", "Ablaufplan.png"],
  ]) {
    const download = page.waitForEvent("download");
    await page.getByRole("button", { name: button }).click();
    expect((await download).suggestedFilename()).toBe(file);
  }

  // Alle Vorlagen rendern ohne Fehler
  for (const [label, token] of [
    ["Sequenz", "Datenbank"],
    ["ER-Diagramm", "PROJEKT"],
    ["Mindmap", "Thema"],
    ["Gantt", "Projektplan"],
    ["Zustände", "Freigegeben"],
  ]) {
    await page.getByLabel("Vorlage einfügen").selectOption({ label });
    await expect.poll(() => previewSvg(page), { message: `Vorlage ${label}` }).toContain(token);
    await expect(page.getByTestId("mermaid-error")).toHaveCount(0);
    await expect(page.getByTestId("save-status")).toHaveText("Ungespeicherte Änderungen");
  }

  // Übersicht: Karte mit gerenderter Vorschau
  await page.getByRole("link", { name: "Grafiken", exact: true }).first().click();
  const card = page.getByTestId("diagram-card").filter({ hasText: "Ablaufplan" });
  await expect(card.getByTestId("diagram-thumb")).toHaveAttribute("src", /^data:image\/svg\+xml/);
  await expect(card).toContainText("Version 3");

  expect(foreign).toEqual([]);
});

test("Excalidraw: anlegen, zeichnen, speichern, neu laden", async ({ page }) => {
  acceptDialogs(page);
  const foreign = trackForeignRequests(page);
  const fontRequests: string[] = [];
  page.on("response", (res) => {
    if (res.url().includes("/api/excalidraw-assets/fonts/")) fontRequests.push(`${res.status()} ${res.url()}`);
  });
  await loginAsAdmin(page);
  await createProject(page, `E2E Excalidraw ${uid()}`);
  const url = await createDiagram(page, "Skizze", "EXCALIDRAW");

  const container = page.getByTestId("excalidraw-container");
  await expect(container.locator("canvas.interactive")).toBeVisible({ timeout: 30_000 });
  await expect(container).toHaveAttribute("data-element-count", "0");

  // Rechteck zeichnen
  // Das Radio-Feld liegt unter seinem Symbol; force klickt trotzdem darauf.
  await container.getByTestId("toolbar-rectangle").click({ force: true });
  const box = (await container.locator("canvas.interactive").boundingBox())!;
  await page.mouse.move(box.x + box.width / 2 - 80, box.y + box.height / 2 - 50);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width / 2 + 80, box.y + box.height / 2 + 50, { steps: 8 });
  await page.mouse.up();
  await expect(container).toHaveAttribute("data-element-count", "1");
  // Text: lädt die Handschrift (Excalifont) — aus der App, nicht vom CDN
  // (Doppelklick auf freie Fläche öffnet den Texteditor)
  const box2 = (await container.locator("canvas.interactive").boundingBox())!;
  await page.keyboard.press("Escape");
  await page.mouse.dblclick(box2.x + box2.width / 2 + 260, box2.y + box2.height / 2);
  await expect(container.locator("textarea")).toBeVisible();
  await page.keyboard.type("Hallo E2E");
  await page.keyboard.press("Escape");
  await expect(container).toHaveAttribute("data-element-count", "2");

  // Automatisches Speichern kann schon zwischendurch Versionen angelegt bzw.
  // zusammengefasst haben (die Nummer steigt dabei weiter).
  await page.getByRole("button", { name: "Speichern" }).click();
  await expect(page.getByTestId("save-status")).toContainText(/Gespeichert \(Version [2-9]\)/);
  const saved = Number(/Version (\d+)/.exec((await page.getByTestId("save-status").textContent()) ?? "")![1]);

  for (const [button, file] of [
    ["Export SVG", "Skizze.svg"],
    ["Export PNG", "Skizze.png"],
  ]) {
    const download = page.waitForEvent("download");
    await page.getByRole("button", { name: button }).click();
    expect((await download).suggestedFilename()).toBe(file);
  }

  // Neu laden: Element ist noch da
  await page.goto(url);
  await expect(container.locator("canvas.interactive")).toBeVisible({ timeout: 30_000 });
  await expect(container).toHaveAttribute("data-element-count", "2");
  await expect(page.getByTestId(`version-${saved}`)).toBeVisible();
  // Öffnen allein erzeugt keine neue Version (auch nicht nach der Autosave-Frist)
  await page.waitForTimeout(3000);
  await expect(page.getByTestId("save-status")).toContainText(`Gespeichert (Version ${saved})`);
  await expect(page.getByTestId(`version-${saved + 1}`)).toHaveCount(0);

  // Übersicht: Vorschaubild als geprüftes PNG über die eigene Route
  await page.getByRole("link", { name: "Grafiken", exact: true }).first().click();
  const thumb = page.getByTestId("diagram-card").filter({ hasText: "Skizze" }).getByTestId("diagram-thumb");
  const src = await thumb.getAttribute("src");
  expect(src).toBe(`/api/grafiken/${url.split("/").pop()}/vorschau?v=${saved}`);
  const res = await page.request.get(src!);
  expect(res.status()).toBe(200);
  expect(res.headers()["content-type"]).toBe("image/png");
  expect(res.headers()["x-content-type-options"]).toBe("nosniff");

  expect(foreign).toEqual([]);
  expect(fontRequests.length).toBeGreaterThan(0);
  expect(fontRequests.filter((r) => !r.startsWith("200 "))).toEqual([]);
});

/** Zeichnet ein Rechteck mit Versatz `dx` (Excalidraw-Editor muss geladen sein). */
async function drawRectangle(page: Page, dx: number) {
  const container = page.getByTestId("excalidraw-container");
  await container.getByTestId("toolbar-rectangle").click({ force: true });
  const box = (await container.locator("canvas.interactive").boundingBox())!;
  const x = box.x + box.width / 2 - 200 + dx;
  const y = box.y + box.height / 2 - 40;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + 60, y + 40, { steps: 6 });
  await page.mouse.up();
  await page.keyboard.press("Escape");
}

test("Excalidraw: automatische Stände werden zusammengefasst, Speichern setzt einen festen Stand", async ({ page }) => {
  acceptDialogs(page);
  await loginAsAdmin(page);
  await createProject(page, `E2E Autosave ${uid()}`);
  const url = await createDiagram(page, "Zusammenfassen", "EXCALIDRAW");
  const container = page.getByTestId("excalidraw-container");
  const status = page.getByTestId("save-status");
  await expect(container.locator("canvas.interactive")).toBeVisible({ timeout: 30_000 });

  // Zwei Zeichenpausen → zwei automatische Speicherungen; die zweite ersetzt die erste.
  await drawRectangle(page, 0);
  await expect(status).toContainText("Gespeichert (Version 2)", { timeout: 15_000 });
  await drawRectangle(page, 120);
  await expect(status).toContainText("Gespeichert (Version 3)", { timeout: 15_000 });
  await expect(page.getByTestId("version-3")).toContainText("automatisch");
  await expect(page.getByTestId("version-2")).toHaveCount(0);
  await expect(page.getByTestId("version-1")).toBeVisible();

  // Speichern ohne Änderung macht Version 3 fest; der nächste automatische Stand wird neu.
  // „Version 3“ steht schon vorher da: auf die Antwort dieses Speicherns warten.
  await untilSaved(page, () => page.getByRole("button", { name: "Speichern" }).click(), { method: "PUT", path: /^\/api\/grafiken\/[^/]+$/ });
  await expect(status).toContainText("Gespeichert (Version 3)");
  await page.goto(url);
  await expect(container.locator("canvas.interactive")).toBeVisible({ timeout: 30_000 });
  await expect(page.getByTestId("version-3")).toBeVisible();
  await expect(page.getByTestId("version-3")).not.toContainText("automatisch");
  await drawRectangle(page, 240);
  await expect(status).toContainText("Gespeichert (Version 4)", { timeout: 15_000 });
  await expect(page.getByTestId("version-4")).toContainText("automatisch");
  await expect(page.getByTestId("version-3")).toBeVisible();
  await expect(container).toHaveAttribute("data-element-count", "3");
});

test("VIEWER sieht Grafiken, kann aber nicht speichern", async ({ page, browser, baseURL }) => {
  acceptDialogs(page);
  const email = `grafik-leser-${uid()}@example.test`;
  await loginAsAdmin(page);
  await inviteUser(page, email);
  await createProject(page, `E2E Grafik-Rechte ${uid()}`);
  await page.getByRole("link", { name: "Mitglieder" }).click();
  await page.getByLabel("Nutzer").selectOption({ label: email });
  await page.getByLabel("Rolle", { exact: true }).selectOption("VIEWER");
  await page.getByRole("button", { name: "Hinzufügen" }).click();
  await expect(page.getByTestId(`member-${email}`)).toBeVisible();
  const url = await createDiagram(page, "Nur lesen", "MERMAID", "Sequenz");
  const diagramId = url.split("/").pop()!;

  const user = await loggedInPage(browser, email);
  await user.goto(url.replace(/\/[^/]+$/, ""));
  await expect(user.getByTestId("diagram-card")).toHaveCount(1);
  await expect(user.getByRole("button", { name: "Grafik anlegen" })).toHaveCount(0);
  await expect(user.getByText("Bearbeiten", { exact: true })).toHaveCount(0);

  await user.goto(url);
  await expect(user.getByTestId("mermaid-preview")).toBeVisible();
  await expect(user.getByTestId("save-status")).toHaveText("Nur lesen");
  await expect(user.getByRole("button", { name: "Speichern" })).toHaveCount(0);
  await expect(user.getByTestId("mermaid-source")).toHaveAttribute("readonly", "");
  await expect(user.getByTestId("version-1")).toBeVisible();
  await expect(user.getByRole("button", { name: "Wiederherstellen" })).toHaveCount(0);

  // Auch direkt am Server abgelehnt
  const res = await user.request.put(`/api/grafiken/${diagramId}`, {
    headers: { "Content-Type": "application/json", Origin: baseURL! },
    data: { content: "flowchart TD\n  X --> Y" },
  });
  expect(res.status()).toBe(403);
  // Fremde Herkunft wird schon vorher abgelehnt
  const cross = await page.request.put(`/api/grafiken/${diagramId}`, {
    headers: { "Content-Type": "application/json", Origin: "https://fremd.example" },
    data: { content: "flowchart TD\n  X --> Y" },
  });
  expect(cross.status()).toBe(403);
  expect((await cross.json()).error).toContain("Herkunft");
  await user.context().close();
});
