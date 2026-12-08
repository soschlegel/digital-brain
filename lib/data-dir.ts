import { mkdir } from "node:fs/promises";
import path from "node:path";

/**
 * Alle persistenten Dateien liegen unter EINEM Ordner (DATA_DIR):
 *   files/  Uploads, nach Inhalts-Hash
 *   repos/  Bare-Repos <id>.git
 *   drops/  Transfer-Ablage
 *   teilen/ kurzlebige Zwischenablage „Teilen an Digital Brain“ (lib/share)
 *   github-sicherung/ Arbeitsordner der Sicherung nach GitHub, je Ziel-Id,
 *           nur während eines Laufs (lib/github-backup, bei Bedarf angelegt)
 *   models/ Whisper-Modelle für die Transkription auf dem Server, nur auf
 *           Admin-Aktion geladen (lib/transcription/models.ts) — nicht sichern
 *   transkription/ Arbeitsordner je Transkription (Tonspur, Abschnitte),
 *           nur während eines Laufs, danach gelöscht
 *   texterkennung/ Arbeitsordner je Texterkennung (Seitenbilder eines
 *           gescannten PDFs), nur während eines Laufs, danach gelöscht
 * Pfade darunter werden nie aus Nutzereingaben gebildet, nur aus Ids/Hashes.
 */
export type DataArea = "files" | "repos" | "drops" | "teilen" | "github-sicherung" | "models" | "transkription" | "texterkennung";

export function dataDir(): string {
  return path.resolve(process.env.DATA_DIR || "./data/app");
}

export function dataPath(area: DataArea): string {
  return path.join(dataDir(), area);
}

/** Legt DATA_DIR und die Unterordner an (idempotent). */
export async function ensureDataDirs(): Promise<void> {
  for (const area of ["files", "repos", "drops", "teilen"] as const) {
    await mkdir(dataPath(area), { recursive: true });
  }
}
