/**
 * Screenshot der Datei-Seite mit Player und Transkript für die Hilfe
 * (docs/anwender/22-audio-und-video.md → public/hilfe-bilder/transkript.png).
 * Eigene kleine Spec, damit nicht der ganze Screenshot-Lauf nötig ist:
 *
 *   npm run test:e2e -- --config=playwright.doku.config.ts e2e-doku/transkript.spec.ts
 *
 * Transkribiert mit dem Schein-whisper aus scripts/media-fake/ (den setzt
 * scripts/e2e.mjs, samt Beispieltext für diesen Lauf) — erfundene
 * Beispieldaten, kein fremdes Material. Beachtet DOKU_BILDER.
 */
import path from "node:path";

import { expect, test } from "@playwright/test";

import { acceptDialogs, createProject, loginAsAdmin, openSettings, setSwitch } from "../e2e/support/helpers";

/** DOKU_BILDER (durch Komma getrennt): nur genannte Bilder schreiben; leer = alle. */
const ONLY = (process.env.DOKU_BILDER ?? "").split(",").map((s) => s.trim()).filter(Boolean);
const WANTED = ONLY.length === 0 || ONLY.includes("transkript");

function tone(seconds: number): Buffer {
  const n = Math.floor(seconds * 16000);
  const buf = Buffer.alloc(44 + n * 2);
  buf.write("RIFF", 0, "latin1");
  buf.writeUInt32LE(36 + n * 2, 4);
  buf.write("WAVEfmt ", 8, "latin1");
  buf.writeUInt32LE(16, 16);
  buf.writeUInt16LE(1, 20);
  buf.writeUInt16LE(1, 22);
  buf.writeUInt32LE(16000, 24);
  buf.writeUInt32LE(32000, 28);
  buf.writeUInt16LE(2, 32);
  buf.writeUInt16LE(16, 34);
  buf.write("data", 36, "latin1");
  buf.writeUInt32LE(n * 2, 40);
  for (let i = 0; i < n; i++) buf.writeInt16LE(Math.round(Math.sin((2 * Math.PI * 330 * i) / 16000) * 6000), 44 + i * 2);
  return buf;
}

test("Hilfe-Bild: Datei mit Transkript", async ({ page }) => {
  test.setTimeout(180_000);
  acceptDialogs(page);
  await loginAsAdmin(page);
  await page.goto("/verwaltung");
  const box = page.getByTestId("transcription-settings");
  await setSwitch(box, true);
  await box.getByTestId("transcription-model").selectOption("tiny");
  await box.getByRole("button", { name: "Speichern" }).click();
  await expect(box.getByTestId("transcription-setup").getByRole("status")).toContainText("Gespeichert");
  const tiny = box.getByTestId("transcription-model-tiny");
  if ((await tiny.getByTestId("transcription-model-state").textContent())?.trim() !== "geladen") {
    await tiny.getByRole("button", { name: "Modell laden" }).click();
    await expect(tiny.getByTestId("transcription-model-state")).toHaveText("geladen", { timeout: 30_000 });
  }

  await createProject(page, "Gartenverein");
  const project = page.url();
  await openSettings(page, "KI-Auswertung");
  const s = page.getByTestId("llm-place-settings");
  await s.getByTestId("llm-place-transcription-mode").selectOption("LOCAL_ONLY");
  await s.getByRole("button", { name: "Speichern" }).click();
  await expect(s.getByRole("status")).toContainText("Gespeichert");

  await page.goto(`${project}/dateien`);
  await page.getByTestId("file-dropzone").locator("input[type=file]:not([capture])").setInputFiles({ name: "vereinssitzung.wav", mimeType: "audio/wav", buffer: tone(45) });
  await page.getByTestId("file-row-vereinssitzung.wav").getByRole("link", { name: "vereinssitzung.wav" }).click();
  await page.getByTestId("transcript").getByRole("button", { name: "Transkribieren" }).click();
  await expect(page.getByTestId("transcript")).toHaveAttribute("data-state", "DONE", { timeout: 90_000 });
  // Nach dem Transkript liest der Worker die Datei neu ein; erst danach verschwindet der Hinweis „wird für die Suche vorbereitet“.
  await expect(async () => {
    await page.reload();
    await expect(page.getByTestId("index-status").first()).toHaveAttribute("data-state", "INDEXED", { timeout: 2000 });
  }).toPass({ timeout: 60_000 });
  await expect(page.getByTestId("transcript")).toHaveAttribute("data-state", "DONE");
  // Etwas höher als sonst, damit Kopf (Projekt, Dateiname, Stichworte) und Transkript ohne Scrollen ins Bild passen.
  await page.setViewportSize({ width: 1280, height: 1050 });
  await page.evaluate(() => window.scrollTo(0, 0));
  if (WANTED) await page.screenshot({ path: path.join(process.cwd(), "public", "hilfe-bilder", "transkript.png"), fullPage: false, animations: "disabled", caret: "hide" });
  await page.setViewportSize({ width: 1280, height: 860 });
  await page.goto("/verwaltung");
  await setSwitch(page.getByTestId("transcription-settings"), false);
});
