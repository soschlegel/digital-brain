/**
 * Misst, wo bei der Indexierung eines großen PDFs die Zeit bleibt und wie
 * lange die Ereignisschleife dabei blockiert (Issue #60).
 *
 *   npx tsx scripts/measure-indexing.ts [Seiten=1000] [Abschnitte zum Einbetten=64]
 *
 * Gemessen werden Textauszug, Zerlegen und Einbetten getrennt — jeweils im
 * Hauptthread (wie früher) und ausgelagert (lib/compute/host.ts), mit der
 * längsten Blockade der Ereignisschleife (Zeitgeber alle 10 ms; gemessen
 * wird seine Verspätung). Ohne Datenbank; das Modell lädt wie im Worker.
 */
import "../lib/load-env";

import { computeThreadScript, configureComputeThreads, stopEmbedThread } from "../lib/compute/host";
import { chunkDocument, passageText } from "../lib/rag/chunk";
import { embedPassages, getExtractor } from "../lib/rag/embedder";
import { extractDocument } from "../lib/rag/extract-safe";
import { makePdf } from "../tests/support/fixtures";

const pagesArg = Number(process.argv[2] ?? 1000);
const embedCount = Number(process.argv[3] ?? 64);

async function measure<T>(label: string, fn: () => Promise<T>): Promise<T> {
  let maxLag = 0;
  let last = performance.now();
  const timer = setInterval(() => {
    const now = performance.now();
    maxLag = Math.max(maxLag, now - last - 10);
    last = now;
  }, 10);
  const t0 = performance.now();
  const out = await fn();
  const ms = performance.now() - t0;
  clearInterval(timer);
  console.log(`${label.padEnd(40)} ${ms.toFixed(0).padStart(7)} ms   längste Blockade ${maxLag.toFixed(0).padStart(5)} ms`);
  return out;
}

const line = "Lorem ipsum dolor sit amet, consectetur adipiscing elit, sed do eiusmod tempor incididunt.";
const pdf = makePdf(Array.from({ length: pagesArg }, (_, i) => [`Seite ${i + 1}`, ...Array.from({ length: 45 }, () => line)]));
console.log(`PDF: ${pagesArg} Seiten, ${(pdf.length / 1e6).toFixed(1)} MB`);
const meta = { name: "gross.pdf", mimeType: "application/pdf" };

const res = await measure("Auszug im Hauptthread", () => extractDocument(pdf, meta));
if (!res.ok) throw new Error(res.reason);
const chunks = await measure("Zerlegen", async () => chunkDocument(res.document));
const passages = chunks.map((c) => passageText("gross.pdf", c)).slice(0, embedCount);
console.log(`  ${chunks.length} Abschnitte; eingebettet werden ${passages.length} (hochrechnen: ×${(chunks.length / passages.length).toFixed(1)})`);
await measure("Modell laden (Hauptthread)", () => getExtractor());
await measure("Einbetten im Hauptthread", () => embedPassages(passages));

configureComputeThreads({ script: computeThreadScript(new URL("../worker/index.ts", import.meta.url).href) });
await measure("Auszug im Worker-Thread", () => extractDocument(pdf, meta));
await measure("Einbetten im Thread (inkl. Modell laden)", () => embedPassages(passages));
await measure("Einbetten im Thread", () => embedPassages(passages));
await stopEmbedThread();
process.exit(0);
