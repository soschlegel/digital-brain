/**
 * Excalidraw-Vorschau nach einer Änderung ohne Vorschaubild (wie über MCP
 * oder Wiederherstellen): Betrachter ohne Schreibrecht sehen sie im Browser
 * gezeichnet, ohne zu speichern; der nächste Betrachter mit Schreibrecht
 * speichert sie (Übersicht bzw. Editor) — ohne neue Version.
 */
import { expect, test, type APIRequestContext, type Page } from "@playwright/test";

import { acceptDialogs, createProject, inviteUser, loggedInPage, loginAsAdmin, uid, expand } from "./support/helpers";

function scene(x: number) {
  const rect = {
    id: `r${x}`,
    type: "rectangle",
    x,
    y: 0,
    width: 160,
    height: 90,
    angle: 0,
    strokeColor: "#1e1e1e",
    backgroundColor: "#a5d8ff",
    fillStyle: "solid",
    strokeWidth: 2,
    strokeStyle: "solid",
    roughness: 1,
    opacity: 100,
    groupIds: [],
    frameId: null,
    roundness: null,
    seed: 7,
    version: 1,
    versionNonce: 1,
    isDeleted: false,
    boundElements: null,
    updated: 1,
    link: null,
    locked: false,
  };
  return JSON.stringify({ type: "excalidraw", version: 2, elements: [rect], appState: { viewBackgroundColor: "#ffffff" }, files: {} });
}

/** Ändert den Inhalt wie ein Client ohne Vorschaubild (MCP-Weg über den Dienst). */
async function saveWithoutPreview(request: APIRequestContext, baseURL: string, id: string, baseVersion: number, x: number) {
  const res = await request.put(`/api/grafiken/${id}`, { headers: { "Content-Type": "application/json", Origin: baseURL }, data: { content: scene(x), baseVersion } });
  expect(res.status()).toBe(200);
  expect((await res.json()).version).toBe(baseVersion + 1);
}

async function previewStatus(page: Page, id: string): Promise<number> {
  return (await page.request.get(`/api/grafiken/${id}/vorschau?probe=${Date.now()}`)).status();
}

test("fehlende Excalidraw-Vorschau: Leser sieht sie gezeichnet, Bearbeiter speichert sie nach", async ({ page, browser, baseURL }) => {
  test.setTimeout(120_000);
  acceptDialogs(page);
  const viewer = `vorschau-leser-${uid()}@example.test`;
  await loginAsAdmin(page);
  await inviteUser(page, viewer);
  await createProject(page, `E2E Vorschau ${uid()}`);
  const projectUrl = page.url();
  await page.goto(`${projectUrl}/mitglieder`);
  await page.getByLabel("Nutzer").selectOption({ label: viewer });
  await page.getByLabel("Rolle", { exact: true }).selectOption("VIEWER");
  await page.getByRole("button", { name: "Hinzufügen" }).click();
  await expect(page.getByTestId(`member-${viewer}`)).toBeVisible();

  await page.goto(`${projectUrl}/grafiken`);
  await expand(page, "new-diagram");
  await page.locator("#new-diagram-title").fill("Nachgeholt");
  await page.locator("#new-diagram-kind").selectOption("EXCALIDRAW");
  await page.getByRole("button", { name: "Grafik anlegen" }).click();
  await expect(page.getByTestId("diagram-heading")).toHaveText("Nachgeholt");
  const id = page.url().split("/").pop()!;
  // Weg von Liste und Editor: beide würden die Vorschau sonst selbst nachholen.
  await page.goto(projectUrl);

  await saveWithoutPreview(page.request, baseURL!, id, 1, 0);
  expect(await previewStatus(page, id)).toBe(404);

  // Leser: im Browser gezeichnet, aber nicht gespeichert
  const reader = await loggedInPage(browser, viewer);
  await reader.goto(`${projectUrl}/grafiken`);
  const readerThumb = reader.getByTestId("diagram-card").filter({ hasText: "Nachgeholt" }).getByTestId("diagram-thumb");
  await expect(readerThumb).toHaveAttribute("data-source", "client", { timeout: 30_000 });
  await expect(readerThumb).toHaveAttribute("src", /^blob:/);
  await reader.waitForTimeout(1000);
  expect(await previewStatus(page, id)).toBe(404);

  // Bearbeiter: gezeichnet und gespeichert — ohne neue Version
  await page.goto(`${projectUrl}/grafiken`);
  const card = page.getByTestId("diagram-card").filter({ hasText: "Nachgeholt" });
  await expect(card.getByTestId("diagram-thumb")).toHaveAttribute("data-source", "client", { timeout: 30_000 });
  await expect.poll(() => previewStatus(page, id), { timeout: 15_000 }).toBe(200);
  await page.reload();
  await expect(card.getByTestId("diagram-thumb")).toHaveAttribute("data-source", "server");
  await expect(card.getByTestId("diagram-thumb")).toHaveAttribute("src", `/api/grafiken/${id}/vorschau?v=2`);
  await expect(card).toContainText("Version 2");
  const img = await page.request.get(`/api/grafiken/${id}/vorschau?v=2`);
  expect(img.headers()["content-type"]).toBe("image/png");

  // Leser sieht jetzt das gespeicherte Bild
  await reader.reload();
  await expect(readerThumb).toHaveAttribute("data-source", "server");

  // Editor holt eine fehlende Vorschau beim Öffnen nach (ohne neue Version)
  await page.goto(projectUrl);
  await reader.goto(projectUrl);
  await saveWithoutPreview(page.request, baseURL!, id, 2, 300);
  expect(await previewStatus(page, id)).toBe(404);
  await page.goto(`${projectUrl}/grafiken/${id}`);
  await expect(page.getByTestId("excalidraw-container").locator("canvas.interactive")).toBeVisible({ timeout: 30_000 });
  await expect.poll(() => previewStatus(page, id), { timeout: 20_000 }).toBe(200);
  await expect(page.getByTestId("save-status")).toContainText("Gespeichert (Version 3)");
  await expect(page.getByTestId("version-4")).toHaveCount(0);

  // Die Route speichert nur für die aktuelle Version, nur mit Herkunft und Schreibrecht
  const png = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";
  const denied = await reader.request.put(`/api/grafiken/${id}/vorschau`, { headers: { "Content-Type": "application/json", Origin: baseURL! }, data: { version: 3, preview: png } });
  expect(denied.status()).toBe(403);
  const cross = await page.request.put(`/api/grafiken/${id}/vorschau`, { headers: { "Content-Type": "application/json", Origin: "https://fremd.example" }, data: { version: 3, preview: png } });
  expect(cross.status()).toBe(403);
  const stale = await page.request.put(`/api/grafiken/${id}/vorschau`, { headers: { "Content-Type": "application/json", Origin: baseURL! }, data: { version: 2, preview: png } });
  expect(await stale.json()).toEqual({ stored: false });

  await reader.context().close();
});
