/**
 * Transkription von Audio und Video (docs/komponenten/transkription.md) mit
 * Schein-Endpunkt (scripts/llm-fake.mjs) und Schein-Programmen
 * (scripts/media-fake/, von scripts/e2e.mjs über FFMPEG_BIN/FFPROBE_BIN/
 * WHISPER_CPP_BIN gesetzt). Instanzweite Schalter (Transkription auf dem
 * Server, Endpunkt) → @pflicht, läuft allein.
 *
 * Abläufe: Server-Weg einschalten und Modell laden (Schein-Modellspeicher,
 * Prüfsumme); Endpunkt mit Fähigkeit „Transkription“ zuweisen; Audio
 * hochladen → Player mit Range-Anfragen → „Transkribieren“ → Text mit
 * Zeitmarken, Klick springt im Player; Suche findet ein Wort aus dem
 * Transkript und springt zur Stelle; „Als Notiz übernehmen“; Server-Weg mit
 * Automatik — währenddessen läuft ein anderer Job (Notiz wird indexiert);
 * Kennzeichen in der Liste; mobil ohne Überlauf.
 */
import { expect, test, type Page } from "@playwright/test";

import { fillNote } from "./support/editor";
import { acceptDialogs, createProject, loginAsAdmin, openSettings, uid, setSwitch } from "./support/helpers";

const FAKE = process.env.LLM_FAKE_URL ?? "";

/** Selbst erzeugter Sinuston als WAV (16 kHz mono). */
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

async function noOverflow(page: Page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true);
}

async function upload(page: Page, projectUrl: string, name: string) {
  await page.goto(`${projectUrl}/dateien`);
  await page.getByTestId("file-dropzone").locator("input[type=file]:not([capture])").setInputFiles({ name, mimeType: "audio/wav", buffer: tone(10) });
  const row = page.getByTestId(`file-row-${name}`);
  await expect(row).toBeVisible({ timeout: 20_000 });
  await row.getByRole("link", { name }).click();
  await expect(page.getByTestId("file-title")).toHaveText(name);
}

async function setLocal(page: Page, enabled: boolean) {
  await page.goto("/verwaltung");
  const box = page.getByTestId("transcription-settings");
  await setSwitch(box, enabled);
  // Ausgeschaltet ist „Modell und Sprache“ eingeklappt.
  if (!enabled) return;
  await box.getByTestId("transcription-model").selectOption("tiny");
  await box.getByRole("button", { name: "Speichern" }).click();
  await expect(box.getByTestId("transcription-setup").getByRole("status")).toContainText("Gespeichert");
}

test("Transkription: Endpunkt und Server, Player, Zeitmarken, Suche, Notiz, Automatik @pflicht", async ({ page }) => {
  test.setTimeout(300_000);
  expect(FAKE).toMatch(/^http:\/\/127\.0\.0\.1:\d+$/);
  acceptDialogs(page);
  await loginAsAdmin(page);
  const id = uid();
  const endpoint = `E2E Whisper ${id}`;

  try {
    // 1. Server-Weg einschalten, Modell laden (Schein-Speicher, Prüfsumme passt)
    await setLocal(page, true);
    const box = page.getByTestId("transcription-settings");
    const tiny = box.getByTestId("transcription-model-tiny");
    if ((await tiny.getByTestId("transcription-model-state").textContent())?.trim() !== "geladen") {
      await tiny.getByRole("button", { name: "Modell laden" }).click();
      await expect(tiny.getByTestId("transcription-model-state")).toHaveText("geladen", { timeout: 30_000 });
    }
    await page.reload();
    await expect(page.getByTestId("transcription-status")).toContainText("Bereit");

    // 2. Endpunkt mit Fähigkeit „Transkription“
    await page.goto("/verwaltung/ki");
    const neu = page.getByTestId("llm-new");
    await neu.getByLabel("Name").fill(endpoint);
    await neu.getByLabel("Schnittstelle").selectOption("OPENAI_COMPATIBLE");
    await neu.getByLabel("Adresse").fill(`${FAKE}/ok/v1`);
    await neu.getByLabel("Modell", { exact: true }).fill("chat-model");
    await neu.getByLabel(/Im eigenen Netz/).check();
    await neu.getByTestId("llm-supports-transcription").check();
    await neu.getByLabel("Modell für Transkription").fill("whisper-fake");
    await neu.getByRole("button", { name: "Endpunkt anlegen" }).click();
    await expect(neu.getByRole("status")).toContainText("KI-Endpunkt angelegt");
    await expect(page.locator(`[data-testid=llm-endpoint][data-name="${endpoint}"]`).getByTestId("llm-transcription")).toContainText("whisper-fake");

    // 3. Projekt A: nur über den Endpunkt
    await createProject(page, `E2E Ton ${id}`);
    const projectA = page.url();
    await openSettings(page, "KI-Auswertung");
    const s = page.getByTestId("llm-place-settings");
    await s.getByTestId("llm-place-mode").selectOption({ label: `${endpoint} — im eigenen Netz` });
    await s.getByTestId("llm-place-answers").uncheck();
    await s.getByTestId("llm-place-summaries").uncheck();
    await s.getByTestId("llm-place-transcribe").check();
    await s.getByTestId("llm-place-transcription-mode").selectOption("ENDPOINT_ONLY");
    await s.getByRole("button", { name: "Speichern" }).click();
    await expect(s.getByRole("status")).toContainText("Gespeichert");
    await expect(page.getByTestId("llm-place-effective")).toContainText("Audio und Video transkribieren");

    // 4. Audio hochladen: Player, Range-Anfragen (Spulen)
    await upload(page, projectA, "besprechung.wav");
    const player = page.getByTestId("media-player");
    await expect(player).toBeVisible();
    const src = await player.getAttribute("src");
    const range = await page.evaluate(async (u) => {
      const r = await fetch(u!, { headers: { Range: "bytes=100-199" } });
      return { status: r.status, type: r.headers.get("content-type"), len: (await r.arrayBuffer()).byteLength };
    }, src);
    expect(range).toEqual({ status: 206, type: "audio/wav", len: 100 });
    await expect.poll(() => player.evaluate((el: HTMLMediaElement) => el.duration), { timeout: 15_000 }).toBeGreaterThan(9);

    // 5. Transkribieren → Text mit Zeitmarken
    const panel = page.getByTestId("transcript");
    await expect(panel.getByTestId("transcript-privacy")).toContainText("im eigenen Netz");
    await panel.getByRole("button", { name: "Transkribieren" }).click();
    await expect(panel).toHaveAttribute("data-state", "DONE", { timeout: 60_000 });
    await expect(panel.getByTestId("transcript-text")).toContainText("Wasserkocher");
    await expect(panel.getByTestId("transcript-origin")).toContainText(endpoint);
    const log = JSON.stringify(await (await fetch(`${FAKE}/__log`)).json());
    expect(log).toContain('"op":"audio/transcriptions"');
    expect(log).toContain('"model":"whisper-fake"');

    // Zeitmarke springt im Player
    await panel.getByTestId("transcript-time").filter({ hasText: "0:08" }).click();
    await expect.poll(() => player.evaluate((el: HTMLMediaElement) => Math.round(el.currentTime))).toBe(8);
    await expect(page).toHaveURL(/#t=8$/);
    const fileUrl = page.url().replace(/#.*$/, "");

    // 6. Suche findet ein Wort aus dem Transkript und springt zur Stelle
    await expect
      .poll(
        async () => {
          await page.goto(`/suche?q=Zebrastreifen`);
          return page.getByTestId("search-hit").filter({ hasText: "besprechung.wav" }).count();
        },
        { timeout: 60_000 },
      )
      .toBeGreaterThan(0);
    const hit = page.getByTestId("search-hit").filter({ hasText: "besprechung.wav" }).first();
    await expect(hit).toContainText("Transkript bei 0:00");
    await hit.getByTestId("search-hit-title").click();
    await expect(page).toHaveURL(/#t=0$/);
    await expect(page.getByTestId("media-player")).toBeVisible();

    // 7. Als Notiz übernehmen
    await page.goto(fileUrl);
    await page.getByTestId("transcript").getByRole("button", { name: "Als Notiz übernehmen" }).click();
    await expect(page.getByTestId("note-title")).toHaveText("Transkript: besprechung.wav", { timeout: 20_000 });
    await expect(page.locator("main")).toContainText("Wasserkocher");

    // 8. Projekt B: nur auf dem Server, automatisch — währenddessen läuft ein anderer Job
    await createProject(page, `E2E Lokal ${id}`);
    const projectB = page.url();
    await openSettings(page, "KI-Auswertung");
    const sb = page.getByTestId("llm-place-settings");
    await sb.getByTestId("llm-place-transcription-mode").selectOption("LOCAL_ONLY");
    await sb.getByTestId("llm-place-auto-transcribe").check();
    await sb.getByRole("button", { name: "Speichern" }).click();
    await expect(sb.getByRole("status")).toContainText("Gespeichert");
    await expect(page.getByTestId("llm-place-auto-note")).toBeVisible();

    await upload(page, projectB, "sprachnachricht.wav");
    const localPanel = page.getByTestId("transcript");
    await expect(localPanel).toHaveAttribute("data-state", /QUEUED|RUNNING/);
    await expect(localPanel).toHaveAttribute("data-state", "RUNNING", { timeout: 20_000 });
    const localFile = page.url();

    // Notiz anlegen, während whisper (Schein, 8 s) läuft: Sie wird trotzdem indexiert.
    const word = `Bahnwärterhaus${id}`;
    await page.goto(`${projectB}/notizen/neu`);
    await page.getByLabel("Titel").fill(`Nebenher ${id}`);
    await fillNote(page, `Die Notiz über das ${word} entsteht während der Transkription.`);
    await page.getByRole("button", { name: "Anlegen" }).click();
    await expect(page.getByTestId("note-title")).toHaveText(`Nebenher ${id}`);
    await expect
      .poll(
        async () => {
          await page.goto(`/suche?q=${encodeURIComponent(word)}`);
          // Nur die eigene Notiz zählt: Bedeutungstreffer aus anderen Specs bewiesen nichts.
          return page.getByTestId("search-hit").filter({ hasText: `Nebenher ${id}` }).count();
        },
        { timeout: 30_000 },
      )
      .toBeGreaterThan(0);
    await page.goto(localFile);
    await expect(page.getByTestId("transcript")).toHaveAttribute("data-state", "RUNNING");

    await expect(page.getByTestId("transcript")).toHaveAttribute("data-state", "DONE", { timeout: 60_000 });
    await expect(page.getByTestId("transcript-text")).toContainText("Leuchtturm");
    await expect(page.getByTestId("transcript-origin")).toContainText("auf diesem Server");

    // 9. Kennzeichen in der Liste, mobil ohne Überlauf
    await page.goto(`${projectB}/dateien`);
    await expect(page.getByTestId("file-row-sprachnachricht.wav").getByTestId("file-transcribed")).toBeVisible();
    await page.setViewportSize({ width: 375, height: 800 });
    await page.goto(localFile);
    await expect(page.getByTestId("transcript-text")).toBeVisible();
    await noOverflow(page);
  } finally {
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto("/verwaltung/ki");
    const c = page.locator(`[data-testid=llm-endpoint][data-name="${endpoint}"]`);
    if ((await c.count()) > 0) {
      await c.getByRole("button", { name: "Endpunkt löschen" }).click();
      await expect(c).toHaveCount(0);
    }
    await setLocal(page, false);
  }
});
