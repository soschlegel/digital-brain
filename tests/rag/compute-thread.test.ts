/**
 * Issue #60: Textauszug und Einbetten laufen im Worker in eigenen Threads,
 * damit die Ereignisschleife frei bleibt. Gemessen wird die Verspätung
 * eines 10-ms-Zeitgebers, während ein großes PDF (1000 Seiten, wie in
 * e2e/pdf.spec.ts) ausgelesen bzw. eingebettet wird.
 *
 * Eine feste Grenze in Millisekunden taugt dafür nicht: Unter Fremdlast
 * verspätet sich der Zeitgeber auch bei freier Schleife (gemessen bis 194 ms),
 * auf einem schnellen Rechner blockiert dagegen selbst das direkte Einbetten
 * teils unter 100 ms. Verglichen wird deshalb mit derselben Rechnung direkt im
 * eigenen Thread, unmittelbar davor gemessen (`expectLoopFree`).
 */
import { existsSync } from "node:fs";
import path from "node:path";
import { setFlagsFromString } from "node:v8";

import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { computeThreadScript, configureComputeThreads, runCompute } from "@/lib/compute/host";
import { computeOps } from "@/lib/compute/ops";
import { chunkDocument, passageText } from "@/lib/rag/chunk";
import { EMBED_BATCH_SIZE, embedPassages, embedTexts } from "@/lib/rag/embedder";
import { extractDocument } from "@/lib/rag/extract-safe";

import { makePdf } from "../support/fixtures";

const entry = new URL("../../worker/index.ts", import.meta.url).href;
const line = "Lorem ipsum dolor sit amet, consectetur adipiscing elit, sed do eiusmod tempor incididunt.";
const bigPdf = () => makePdf(Array.from({ length: 1000 }, (_, i) => [`Seite ${i + 1}`, ...Array.from({ length: 45 }, () => line)]));
const pdfMeta = { name: "gross.pdf", mimeType: "application/pdf" };

/** Längste Verspätung eines 10-ms-Zeitgebers während `fn`. */
async function maxLagDuring<T>(fn: () => Promise<T>): Promise<{ value: T; maxLag: number; ms: number }> {
  let maxLag = 0;
  let last = performance.now();
  const timer = setInterval(() => {
    const now = performance.now();
    maxLag = Math.max(maxLag, now - last - 10);
    last = now;
  }, 10);
  const t0 = performance.now();
  try {
    const value = await fn();
    // Blockiert `fn` bis zum Schluss, kam der Zeitgeber nicht mehr dran.
    maxLag = Math.max(maxLag, performance.now() - last - 10);
    return { value, maxLag, ms: performance.now() - t0 };
  } finally {
    clearInterval(timer);
  }
}

/**
 * Die Schleife bleibt frei: Im Thread blockiert sie höchstens `share` dessen,
 * was dieselbe Rechnung direkt blockiert. Bis zu drei Messpaare, verglichen
 * wird je die kleinste Blockade — eine echte tritt in jedem Durchgang auf, ein
 * Aussetzer des Rechners nicht.
 */
async function expectLoopFree<T>(share: number, direct: () => Promise<unknown>, threaded: () => Promise<T>): Promise<T> {
  const directLags: number[] = [];
  const threadLags: number[] = [];
  for (;;) {
    directLags.push((await maxLagDuring(direct)).maxLag);
    const { value, maxLag } = await maxLagDuring(threaded);
    threadLags.push(maxLag);
    const limit = Math.min(...directLags) * share;
    const best = Math.min(...threadLags);
    if (best < limit) return value;
    if (threadLags.length < 3) continue;
    const ms = (l: number[]) => l.map((x) => x.toFixed(0)).join(", ");
    expect(best, `längste Blockade im Thread ${ms(threadLags)} ms, direkt ${ms(directLags)} ms`).toBeLessThan(limit);
  }
}

describe("Rechen-Threads (Worker)", () => {
  beforeAll(() => configureComputeThreads({ script: computeThreadScript(entry) }));
  afterAll(() => configureComputeThreads(null));

  it("findet das Thread-Skript neben dem Einstieg (Quelle und Bündel)", () => {
    expect(computeThreadScript(entry).pathname).toMatch(/lib\/compute\/thread-entry\.ts$/);
    expect(computeThreadScript("file:///app/dist/worker.js").pathname).toBe("/app/dist/compute-thread.js");
  });

  it("liefert im Thread dasselbe wie direkt (Seiten und Eckdaten)", async () => {
    const pdf = makePdf([["Erste Seite mit genug Text für die Textebene."], ["Zweite Seite, ebenfalls mit Text darauf."]]);
    const res = await extractDocument(pdf, pdfMeta);
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.document).toEqual({ format: "pages", pages: ["Erste Seite mit genug Text für die Textebene.", "Zweite Seite, ebenfalls mit Text darauf."] });
    expect(res.meta?.pageCount).toBe(2);
  });

  it("großes PDF (1000 Seiten): die Ereignisschleife bleibt frei", async () => {
    const pdf = bigPdf();
    // Direkt blockiert der Auszug fast die ganze Laufzeit (gemessen 1,5 s am
    // Stück); im Thread bleibt nur der Versand der Daten (unter 20 ms).
    const value = await expectLoopFree(
      0.1,
      () => computeOps.extract({ data: new Uint8Array(pdf), ...pdfMeta }),
      () => extractDocument(pdf, pdfMeta),
    );
    expect(value.ok).toBe(true);
    // Rund 4 100 Zeichen je Seite: nach 2 Mio. Zeichen ist Schluss (MAX_EXTRACT_CHARS).
    if (value.ok && value.document.format === "pages") expect(value.document.pages.length).toBeGreaterThan(400);
    expect(value.ok && value.truncated).toBe(true);
  }, 120_000);

  it("Zeitlimit beendet den Thread; der Auszug meldet „nicht indexierbar“", async () => {
    const res = await runCompute("extract", { data: new Uint8Array(bigPdf()), ...pdfMeta }, { timeoutMs: 30 });
    expect(res).toMatchObject({ ok: false, kind: "timeout" });
  });

  it("Speichergrenze: zu wenig Speicher endet als bekannte Ergebnisart", async () => {
    // Steht --max-old-space-size in NODE_OPTIONS (Cloud-Umgebungen, manche
    // Rechner), gilt der Wert für jeden Thread und sticht `resourceLimits`: Der
    // Auszug liefe mit z. B. 8 GB durch. 0 = nicht gesetzt; wirkt nur auf
    // Threads, die ab jetzt in diesem Testprozess entstehen.
    setFlagsFromString("--max-old-space-size=0");
    const res = await runCompute("extract", { data: new Uint8Array(bigPdf()), ...pdfMeta }, { timeoutMs: 60_000, maxMemoryMb: 4 });
    expect(res.ok).toBe(false);
    if (!res.ok) expect(["memory", "crash"]).toContain(res.kind);
  }, 90_000);

  it("Abbruch (AbortSignal) beendet den Thread und wirft", async () => {
    const ac = new AbortController();
    setTimeout(() => ac.abort(new Error("Worker beendet")), 20);
    await expect(extractDocument(bigPdf(), pdfMeta, { signal: ac.signal })).rejects.toThrow();
  });

  // Das Modell liegt lokal im Cache (TRANSFORMERS_CACHE_DIR); in der CI ohne
  // Modell wird dieser Teil übersprungen statt aus dem Netz zu laden.
  const cache = process.env.TRANSFORMERS_CACHE_DIR;
  const hasModel = !!cache && existsSync(path.join(cache, "Xenova", "multilingual-e5-small"));
  it.skipIf(!hasModel)(
    "Einbetten im Thread: gleiche Vektoren, Ereignisschleife frei",
    async () => {
      const pdf = bigPdf();
      const res = await extractDocument(pdf, pdfMeta);
      if (!res.ok) throw new Error(res.reason);
      const passages = chunkDocument(res.document)
        .slice(0, 48)
        .map((c) => passageText("gross.pdf", c));
      await embedPassages(passages.slice(0, 4)); // Modell im Thread laden
      const direkt = (texts: string[]) => embedTexts(texts, { batchSize: EMBED_BATCH_SIZE }); // Stapelgröße = ohne Thread
      await direkt(passages.slice(0, 4)); // und im eigenen
      // Direkt blockiert jeder Stapel für sich (gemessen ab 76 ms, im Thread meist unter 20 ms).
      const value = await expectLoopFree(
        0.5,
        () => direkt(passages),
        () => embedPassages(passages),
      );
      expect(value).toHaveLength(passages.length);
      // Direkt gerechnet (explizite Stapelgröße = ohne Thread) kommt dasselbe heraus.
      const direct = await embedTexts(passages.slice(0, 2), { batchSize: 2 });
      const dot = direct[0].reduce((s, x, i) => s + x * value[0][i], 0);
      expect(dot).toBeGreaterThan(0.999);
    },
    180_000,
  );
});
