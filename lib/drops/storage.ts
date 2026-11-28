/**
 * Dateien der Transfer-Ablage unter DATA_DIR/drops/<schlüssel>.
 * Der Schlüssel ist serverseitig erzeugter Zufall (32 Hex-Zeichen) — der
 * Dateiname des Nutzers taucht im Pfad nie auf.
 */
import { randomBytes } from "node:crypto";
import { createReadStream, type ReadStream } from "node:fs";
import { mkdir, rename, rm } from "node:fs/promises";
import path from "node:path";

import { dataPath } from "@/lib/data-dir";

const KEY_RE = /^[0-9a-f]{32}$/;

export function newStorageKey(): string {
  return randomBytes(16).toString("hex");
}

/** Absoluter Pfad; wirft bei ungültigem Schlüssel (Schutz vor Pfadmanipulation). */
export function dropFilePath(storageKey: string): string {
  if (!KEY_RE.test(storageKey)) throw new Error("Ungültiger Speicherschlüssel.");
  return path.join(dataPath("drops"), storageKey);
}

/** Bringt eine fertig geschriebene temporäre Datei an ihren Platz. */
export async function placeDropFile(tempPath: string, storageKey: string): Promise<void> {
  await mkdir(dataPath("drops"), { recursive: true });
  await rename(tempPath, dropFilePath(storageKey));
}

export function openDropFile(storageKey: string): ReadStream {
  return createReadStream(dropFilePath(storageKey));
}

export async function removeDropFile(storageKey: string | null | undefined): Promise<void> {
  if (!storageKey || !KEY_RE.test(storageKey)) return;
  await rm(dropFilePath(storageKey), { force: true });
}
