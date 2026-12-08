/**
 * Job `transcription.model.download`: Whisper-Modell laden (./models.ts) und
 * den Zustand für die Administration fortschreiben (Fortschritt, Fehler).
 */
import { downloadModel, isModelName, type DownloadDeps } from "./models";
import { writeModelState } from "./settings";

export async function runModelDownload(payload: { model: string }, opts: { signal?: AbortSignal; log?: (m: string) => void; jobId?: string } & Pick<DownloadDeps, "fetch"> = {}): Promise<boolean> {
  if (!isModelName(payload.model)) return false;
  const name = payload.model;
  let lastWrite = 0;
  try {
    const res = await downloadModel(name, {
      signal: opts.signal,
      fetch: opts.fetch,
      onProgress: (bytes, total) => {
        // Höchstens alle 2 s in die Datenbank (Anzeige in der Administration).
        if (Date.now() - lastWrite < 2000) return;
        lastWrite = Date.now();
        void writeModelState(name, { state: "downloading", bytes, total, error: null }).catch(() => undefined);
      },
    });
    await writeModelState(name, { state: "ready", bytes: res.bytes, total: res.bytes, error: null });
    opts.log?.(`Modell ${name} geladen und geprüft (${res.bytes} Byte)`);
    return true;
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    await writeModelState(name, { state: "failed", bytes: 0, total: 0, error: message.slice(0, 500) });
    opts.log?.(`Modell ${name}: ${message}`);
    return false;
  }
}
