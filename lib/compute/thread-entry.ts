/**
 * Einstieg der Rechen-Threads (lib/compute/host.ts). Gebündelt als
 * `dist/compute-thread.js` (scripts/build-server.mjs), in der Entwicklung
 * über tsx direkt aus dieser Datei.
 *
 * - Modus "once": genau eine Operation (Textauszug, Auswertung), Ergebnis
 *   zurück; der Host beendet den Thread danach.
 * - Modus "embed": dauerhaft; bettet Texte mit dem gemeinsamen Modell ein.
 */
import { parentPort, workerData } from "node:worker_threads";

import { embedTexts } from "../rag/embedder";

import { computeOps, type ComputeOps } from "./ops";

const port = parentPort;
if (!port) throw new Error("Nur als Worker-Thread nutzbar.");

const mode = (workerData as { mode?: string } | null)?.mode;

function errorOf(err: unknown): { name: string; message: string } {
  return err instanceof Error ? { name: err.name, message: err.message } : { name: "Error", message: String(err) };
}

if (mode === "embed") {
  port.on("message", (msg: { id: number; texts: string[] }) => {
    embedTexts(msg.texts).then(
      (vectors) => port.postMessage({ id: msg.id, ok: true, vectors }),
      (err: unknown) => port.postMessage({ id: msg.id, ok: false, error: errorOf(err).message }),
    );
  });
} else {
  port.once("message", (msg: { op: keyof ComputeOps; input: never }) => {
    const fn = computeOps[msg.op] as ((input: never) => Promise<unknown>) | undefined;
    if (!fn) {
      port.postMessage({ ok: false, error: { name: "Error", message: `Unbekannte Operation: ${String(msg.op)}` } });
      return;
    }
    fn(msg.input).then(
      (value) => port.postMessage({ ok: true, value }),
      (err: unknown) => port.postMessage({ ok: false, error: errorOf(err) }),
    );
  });
}
