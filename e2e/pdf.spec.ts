/**
 * PDF-Betrachter der App (pdf.js, components/content/pdf-viewer.tsx):
 * gerenderte Seiten (Canvas-Pixel), Seitenzahl, Blättern, Zoom, Download,
 * Textebene, Links, ältere Version, Transfer — am Desktop und im
 * Mobilprofil (dort ohne horizontalen Überlauf); defektes PDF; keine
 * Anfragen an fremde Hosts; Auslieferung der pdf.js-Dateien.
 */
import { readFileSync } from "node:fs";
import path from "node:path";

import { devices, expect, test, type Page } from "@playwright/test";

import { makePdf } from "../tests/support/fixtures";

import { createProject, expand, loginAsAdmin, uid } from "./support/helpers";

const PAGES = [
  ["Ein kurzes Handbuch.", "Hier steht ein Link zur Beispielseite."],
  ["Zweite Seite mit Text."],
  ["Dritte und letzte Seite."],
];

function samplePdf(): Buffer {
  return makePdf(PAGES, {
    banner: true,
    links: [
      { page: 0, uri: "https://example.org/handbuch" },
      { page: 0, uri: "javascript:alert(1)" },
    ],
    openActionJs: "app.alert('pdf-js-ausgefuehrt');",
  });
}

/** Merkt sich alle Anfragen an andere Hosts (die App läuft ohne Internet). */
function watchForeignRequests(page: Page): string[] {
  const foreign: string[] = [];
  page.on("request", (r) => {
    const u = new URL(r.url());
    if ((u.protocol === "http:" || u.protocol === "https:") && u.hostname !== "localhost") foreign.push(r.url());
  });
  return foreign;
}

/** Anteil nicht weißer Pixel im Canvas der Seite (0 … 1). */
async function inkRatio(page: Page, viewer: string, pageNo: number): Promise<number> {
  return page.getByTestId(viewer).getByTestId(`pdf-page-${pageNo}`).locator("canvas").evaluate((c: HTMLCanvasElement) => {
    const ctx = c.getContext("2d");
    if (!ctx || c.width === 0 || c.height === 0) return 0;
    const d = ctx.getImageData(0, 0, c.width, c.height).data;
    let ink = 0;
    for (let i = 0; i < d.length; i += 4) if (d[i + 3] > 0 && (d[i] < 200 || d[i + 1] < 200 || d[i + 2] < 200)) ink++;
    return ink / (c.width * c.height);
  });
}

async function uploadPdf(page: Page, name: string, buffer: Buffer) {
  await page.getByRole("link", { name: "Dateien", exact: true }).click();
  await page.getByTestId("file-dropzone").locator("input[type=file]:not([capture])").setInputFiles([{ name, mimeType: "application/pdf", buffer }]);
  await page.getByTestId(`file-row-${name}`).getByRole("link").click();
  await expect(page).toHaveURL(/\/dateien\/[^/?]+$/);
}

async function expectViewerWorks(page: Page, opts: { screenshot: string }) {
  const viewer = page.getByTestId("file-preview-pdf");
  await expect(viewer).toHaveAttribute("data-state", "ready", { timeout: 30_000 });
  await expect(viewer).toHaveAttribute("data-pages", "3");
  await expect(viewer.getByTestId("pdf-page-indicator")).toHaveText("1 / 3");
  await expect(viewer.getByTestId("pdf-page-1")).toHaveAttribute("data-rendered", "1");
  expect(await inkRatio(page, "file-preview-pdf", 1)).toBeGreaterThan(0.005);
  // Textebene: Text ist auswählbar vorhanden.
  await expect(viewer.getByTestId("pdf-page-1").locator(".pdf-text-layer")).toContainText("Ein kurzes Handbuch.");
  // Links: nur der http(s)-Link, mit noopener/noreferrer; javascript: nie.
  const links = viewer.getByTestId("pdf-link");
  await expect(links).toHaveCount(1);
  await expect(links).toHaveAttribute("href", "https://example.org/handbuch");
  await expect(links).toHaveAttribute("rel", /noopener/);
  await expect(links).toHaveAttribute("rel", /noreferrer/);
  await expect(links).toHaveAttribute("target", "_blank");
  await page.screenshot({ path: `test-results/${opts.screenshot}`, fullPage: false });

  // Blättern: nächste Seite → Anzeige und gerenderte Seite.
  await viewer.getByRole("button", { name: "Nächste Seite" }).click();
  await expect(viewer.getByTestId("pdf-page-indicator")).toHaveText("2 / 3");
  await expect(viewer.getByTestId("pdf-page-2")).toHaveAttribute("data-rendered", "1");
  expect(await inkRatio(page, "file-preview-pdf", 2)).toBeGreaterThan(0.005);
  // Scrollen bis ans Ende → letzte Seite.
  await viewer.getByTestId("pdf-scroller").evaluate((el) => el.scrollTo({ top: el.scrollHeight }));
  await expect(viewer.getByTestId("pdf-page-indicator")).toHaveText("3 / 3");
  await expect(viewer.getByTestId("pdf-page-3")).toHaveAttribute("data-rendered", "1");

  // Zoom: größer → breitere Seite; „Breite“ passt wieder an.
  const widthBefore = (await viewer.getByTestId("pdf-page-3").boundingBox())!.width;
  const zoomBefore = await viewer.getByTestId("pdf-zoom").textContent();
  await viewer.getByRole("button", { name: "Vergrößern" }).click();
  await expect(viewer.getByTestId("pdf-zoom")).not.toHaveText(zoomBefore!);
  await expect.poll(async () => (await viewer.getByTestId("pdf-page-3").boundingBox())!.width).toBeGreaterThan(widthBefore + 5);
  await expect(viewer.getByTestId("pdf-page-indicator")).toHaveText("3 / 3");
  await viewer.getByRole("button", { name: "Breite" }).click();
  await expect.poll(async () => Math.round((await viewer.getByTestId("pdf-page-3").boundingBox())!.width)).toBe(Math.round(widthBefore));
  await viewer.getByRole("button", { name: "Verkleinern" }).click();
  await expect.poll(async () => (await viewer.getByTestId("pdf-page-3").boundingBox())!.width).toBeLessThan(widthBefore - 5);

  // Vollbild und zurück.
  await viewer.getByRole("button", { name: "Vollbild" }).click();
  await expect(viewer).toHaveAttribute("data-fullscreen", "1");
  await page.keyboard.press("Escape");
  await expect(viewer).toHaveAttribute("data-fullscreen", "0");

  // Download über den Knopf.
  const [download] = await Promise.all([page.waitForEvent("download"), viewer.getByTestId("pdf-download").click()]);
  expect(download.suggestedFilename()).toBe("handbuch.pdf");
  // „Im Browser öffnen“: neuer Tab auf die Inhaltsroute.
  await expect(viewer.getByTestId("pdf-open-browser")).toHaveAttribute("href", /^\/api\/files\/[^/]+\/content\?version=\d+$/);
  await expect(viewer.getByTestId("pdf-open-browser")).toHaveAttribute("target", "_blank");
}

test("PDF-Betrachter am Desktop: Seiten, Blättern, Zoom, Download, Links, ältere Version", async ({ page }) => {
  const foreign = watchForeignRequests(page);
  const dialogs: string[] = [];
  page.on("dialog", (d) => {
    dialogs.push(d.message());
    void d.dismiss();
  });
  await loginAsAdmin(page);
  await createProject(page, `E2E PDF ${uid()}`);
  await uploadPdf(page, "handbuch.pdf", samplePdf());
  await expect(page.locator("iframe")).toHaveCount(0);
  await expectViewerWorks(page, { screenshot: "pdf-desktop.png" });

  // Neue Version hochladen → ältere über „Ansehen“ im Betrachter.
  await expand(page, "file-replace-menu");
  await page.getByTestId("file-replace").locator("input[type=file]").setInputFiles({
    name: "handbuch.pdf",
    mimeType: "application/pdf",
    buffer: makePdf([["Neue Fassung, nur eine Seite."]]),
  });
  await expect(page.getByTestId("file-meta")).toContainText("Version 2");
  await expect(page.getByTestId("file-preview-pdf")).toHaveAttribute("data-pages", "1", { timeout: 30_000 });
  // Nach dem Hochladen lädt die Seite nach; ein Klick mitten hinein ging gelegentlich verloren (#142).
  await expect(async () => {
    await page.getByTestId("file-version-1").getByRole("link", { name: "Ansehen" }).click();
    await expect(page).toHaveURL(/\?version=1$/, { timeout: 5_000 });
  }).toPass({ timeout: 30_000 });
  await expect(page.getByTestId("file-old-version")).toContainText("Version 1");
  await expect(page.getByTestId("file-preview-pdf")).toHaveAttribute("data-pages", "3", { timeout: 30_000 });
  await page.getByTestId("file-old-version").getByRole("link", { name: "Zur aktuellen Version" }).click();
  await expect(page.getByTestId("file-preview-pdf")).toHaveAttribute("data-pages", "1", { timeout: 30_000 });

  expect(dialogs, "PDF-eigenes JavaScript darf nie laufen").toEqual([]);
  expect(foreign, "keine Anfragen an fremde Hosts").toEqual([]);
});

test("defektes PDF zeigt eine verständliche Meldung", async ({ page }) => {
  await loginAsAdmin(page);
  await createProject(page, `E2E PDF kaputt ${uid()}`);
  await uploadPdf(page, "kaputt.pdf", Buffer.from("Das ist kein PDF, nur Text mit falscher Endung.\n".repeat(20)));
  const viewer = page.getByTestId("file-preview-pdf");
  await expect(viewer).toHaveAttribute("data-state", "error", { timeout: 30_000 });
  await expect(viewer.getByTestId("pdf-error")).toHaveAttribute("data-reason", "invalid");
  await expect(viewer.getByTestId("pdf-error")).toContainText("kein gültiges PDF");
  await expect(viewer.getByTestId("pdf-download")).toBeVisible();
});

test("großes PDF: lädt stückweise (Range) und zeichnet nur sichtbare Seiten", async ({ page }) => {
  // 1000 Seiten mit je 45 langen Zeilen (rund 4,7 MB).
  const line = "Lorem ipsum dolor sit amet, consectetur adipiscing elit, sed do eiusmod tempor incididunt.";
  const big = makePdf(Array.from({ length: 1000 }, (_, i) => [`Seite ${i + 1}`, ...Array.from({ length: 45 }, () => line)]));
  expect(big.length).toBeGreaterThan(4_000_000);
  let rangeRequests = 0;
  let rangeBytes = 0;
  page.on("response", (r) => {
    if (r.request().headers()["range"] && r.url().includes("/content")) {
      rangeRequests++;
      const m = /bytes (\d+)-(\d+)/.exec(r.headers()["content-range"] ?? "");
      if (m) rangeBytes += Number(m[2]) - Number(m[1]) + 1;
    }
  });
  await loginAsAdmin(page);
  await createProject(page, `E2E PDF groß ${uid()}`);
  await uploadPdf(page, "gross.pdf", big);
  const viewer = page.getByTestId("file-preview-pdf");
  await expect(viewer).toHaveAttribute("data-state", "ready", { timeout: 30_000 });
  await expect(viewer).toHaveAttribute("data-pages", "1000");
  await expect(viewer.getByTestId("pdf-page-1")).toHaveAttribute("data-rendered", "1");
  expect(rangeRequests).toBeGreaterThan(0);
  // Nicht die ganze Datei, nur die gebrauchten Stücke (Anfang, Querverweise am Ende, letzte Seite).
  expect(rangeBytes).toBeLessThan(big.length / 2);
  // Nur Seiten nahe dem sichtbaren Bereich sind gezeichnet.
  expect(await viewer.locator("[data-rendered='1']").count()).toBeLessThan(10);
  // Ans Ende springen: letzte Seite wird gezeichnet, die erste freigegeben.
  await viewer.getByTestId("pdf-scroller").evaluate((el) => el.scrollTo({ top: el.scrollHeight }));
  await expect(viewer.getByTestId("pdf-page-indicator")).toHaveText("1000 / 1000");
  await expect(viewer.getByTestId("pdf-page-1000")).toHaveAttribute("data-rendered", "1", { timeout: 20_000 });
  await expect(viewer.getByTestId("pdf-page-1")).toHaveAttribute("data-rendered", "0");
  await expect(viewer.getByTestId("pdf-page-1000").locator(".pdf-text-layer")).toContainText("Seite 1000");
});

test("PDF in der Transfer-Ablage ansehen", async ({ page }) => {
  await loginAsAdmin(page);
  await page.goto("/transfer");
  const name = `transfer-${uid()}.pdf`;
  await page.getByTestId("transfer-file-input").setInputFiles([{ name, mimeType: "application/pdf", buffer: samplePdf() }]);
  const item = page.getByTestId("drop-item").filter({ hasText: name });
  await item.getByTestId("drop-view").click();
  const viewer = item.getByTestId("drop-pdf-viewer");
  await expect(viewer).toHaveAttribute("data-state", "ready", { timeout: 30_000 });
  await expect(viewer.getByTestId("pdf-page-indicator")).toHaveText("1 / 3");
  await expect(viewer.getByTestId("pdf-page-1")).toHaveAttribute("data-rendered", "1");
  expect(await inkRatio(page, "drop-pdf-viewer", 1)).toBeGreaterThan(0.005);
  await item.getByTestId("drop-view").click();
  await expect(viewer).toHaveCount(0);
  await item.getByRole("button", { name: "Löschen" }).click();
  await expect(item).toHaveCount(0);
});

test("pdf.js-Dateien kommen aus der App (Worker, Schriften, CMaps, WebAssembly), Range-Anfragen", async ({ page, request }) => {
  const version = (JSON.parse(readFileSync(path.join(process.cwd(), "node_modules", "pdfjs-dist", "package.json"), "utf8")) as { version: string }).version;
  const worker = await request.get(`/api/pdfjs/${version}/build/pdf.worker.min.mjs`);
  expect(worker.status()).toBe(200);
  expect(worker.headers()["content-type"]).toMatch(/^text\/javascript/);
  expect(worker.headers()["cache-control"]).toContain("immutable");
  expect(worker.headers()["content-security-policy"]).toContain("default-src 'none'");
  for (const [p, type] of [
    ["wasm/openjpeg.wasm", "application/wasm"],
    ["standard_fonts/LiberationSans-Regular.ttf", "font/ttf"],
    ["cmaps/UniJIS-UTF16-H.bcmap", "application/octet-stream"],
  ] as const) {
    const res = await request.get(`/api/pdfjs/${version}/${p}`);
    expect(res.status(), p).toBe(200);
    expect(res.headers()["content-type"], p).toBe(type);
  }
  // Nicht freigegeben: Skript-Sandbox für PDF-JavaScript, Quelltext-Karten, fremde Versionen, Pfad-Tricks.
  for (const p of [`${version}/wasm/quickjs-eval.wasm`, `${version}/build/pdf.worker.mjs.map`, `0.0.1/build/pdf.worker.min.mjs`, `${version}/../package.json`, `${version}/build/pdf.mjs`]) {
    expect((await request.get(`/api/pdfjs/${p}`)).status(), p).toBe(404);
  }

  // Range auf der Inhaltsroute (pdf.js lädt große Dateien in Stücken).
  await loginAsAdmin(page);
  await createProject(page, `E2E PDF Range ${uid()}`);
  const buffer = samplePdf();
  await uploadPdf(page, "range.pdf", buffer);
  const id = page.url().split("/").pop()!;
  const full = await page.request.get(`/api/files/${id}/content`);
  expect(full.headers()["accept-ranges"]).toBe("bytes");
  // Größe bekannt (Next.js 16 verwarf sie; server.ts stellt sie wieder her) — Downloads zeigen Fortschritt.
  expect(full.headers()["content-length"]).toBe(String(buffer.length));
  expect(full.headers()["x-db-content-length"]).toBeUndefined();
  const part = await page.request.get(`/api/files/${id}/content`, { headers: { Range: "bytes=0-9" } });
  expect(part.status()).toBe(206);
  expect(part.headers()["content-range"]).toBe(`bytes 0-9/${buffer.length}`);
  expect(part.headers()["content-length"]).toBe("10");
  expect((await part.body()).toString("latin1")).toBe(buffer.subarray(0, 10).toString("latin1"));
  const tail = await page.request.get(`/api/files/${id}/content`, { headers: { Range: "bytes=-5" } });
  expect(tail.status()).toBe(206);
  expect((await tail.body()).length).toBe(5);
  const bad = await page.request.get(`/api/files/${id}/content`, { headers: { Range: `bytes=${buffer.length + 10}-` } });
  expect(bad.status()).toBe(416);
  const stale = await page.request.get(`/api/files/${id}/content`, { headers: { Range: "bytes=0-9", "If-Range": '"anders"' } });
  expect(stale.status()).toBe(200);
  expect((await stale.body()).length).toBe(buffer.length);
});

test.describe("im Mobilprofil", () => {
  const pixel = devices["Pixel 7"];
  test.use({ viewport: { width: 360, height: 740 }, userAgent: pixel.userAgent, deviceScaleFactor: pixel.deviceScaleFactor, isMobile: true, hasTouch: true });

  test("PDF-Betrachter am Handy: rendert, blättert, zoomt, ohne horizontalen Überlauf", async ({ page }) => {
    const foreign = watchForeignRequests(page);
    const downloads: string[] = [];
    page.on("download", (d) => downloads.push(d.suggestedFilename()));
    await loginAsAdmin(page);
    await createProject(page, `E2E PDF mobil ${uid()}`);
    await page.getByRole("link", { name: "Dateien", exact: true }).click();
    await page.getByTestId("file-dropzone").locator("input[type=file]:not([capture])").setInputFiles([{ name: "handbuch.pdf", mimeType: "application/pdf", buffer: samplePdf() }]);
    await page.getByTestId("file-row-handbuch.pdf").getByRole("link").click();
    // Früher: <iframe> → Chrome auf Android lud das PDF nur herunter.
    await expect(page.getByTestId("file-preview-pdf")).toHaveAttribute("data-state", "ready", { timeout: 30_000 });
    expect(downloads, "Öffnen der Seite darf keinen Download auslösen").toEqual([]);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(overflow).toBeLessThanOrEqual(0);
    // Seite passt in die Breite und ist scharf (Gerätepixel, begrenzt auf 2×).
    const canvas = page.getByTestId("file-preview-pdf").getByTestId("pdf-page-1").locator("canvas");
    await expect(page.getByTestId("file-preview-pdf").getByTestId("pdf-page-1")).toHaveAttribute("data-rendered", "1");
    const ratio = await canvas.evaluate((c: HTMLCanvasElement) => c.width / c.getBoundingClientRect().width);
    expect(ratio).toBeGreaterThan(1.9);
    expect(ratio).toBeLessThan(2.1);
    await page.getByTestId("file-preview-pdf").scrollIntoViewIfNeeded();
    await page.screenshot({ path: "test-results/pdf-mobil.png" });
    await expectViewerWorks(page, { screenshot: "pdf-mobil-betrachter.png" });
    const after = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(after).toBeLessThanOrEqual(0);
    expect(foreign).toEqual([]);
  });
});
