/**
 * Quellen-Registry der Indexierung.
 *
 * Jede Quellart (`sourceType`: NOTE, FILE, später DIAGRAM, REPO) meldet
 * hier, wie ihr Text samt Titel, Projekt und Topic geladen wird und wie
 * Suchtreffer zu Titel und Link kommen. Indexierung (index.ts) und Suche
 * (search.ts) kennen nur diese Schnittstelle.
 *
 * Neue Quellart anbinden (z. B. Grafiken):
 *   1. `SourceProvider` implementieren (eigener Bereich, z. B. lib/diagrams/source.ts)
 *   2. unten in `BUILTIN_SOURCES` eintragen
 *   3. bei jeder Änderung `requestIndex(type, id)`, beim Löschen
 *      `removeIndex(type, id, tx)`, beim Verschieben `moveIndex(…)` aufrufen
 *      (lib/rag/index.ts).
 */
import type { ChunkSourceType, Prisma } from "@prisma/client";

import { fileSource, noteSource } from "@/lib/content/sources";
import { diagramSource } from "@/lib/diagrams/source";

import type { ExtractedDocument } from "./extract";

export type SourceType = ChunkSourceType;

/** Wo eine Quelle hängt — danach filtert die Rechteprüfung die Chunks. */
export type SourceScope = { projectId: string; topicId: string | null; updatedAt: Date };

export type LoadedSource = SourceScope & {
  title: string;
  /** Zusätzliche Angaben, die jeder Chunk in `metadata.source` mitträgt (klein halten). */
  metadata?: Prisma.InputJsonObject;
} & (
    | { document: ExtractedDocument; truncated?: boolean }
    /** Kein Textauszug möglich (z. B. Bild) — Status „nicht indexierbar“, kein Fehler. */
    | { unsupported: string }
  );

export type SourceDescription = {
  title: string;
  /** Adresse in der Web-Oberfläche. */
  href: string;
  projectId: string;
  topicId: string | null;
};

export interface SourceProvider {
  type: SourceType;
  /** Anzeigename der Quellart (Singular), z. B. „Notiz“. */
  label: string;
  /** Lädt Text und Ort; null = Quelle existiert nicht (mehr). */
  load(sourceId: string): Promise<LoadedSource | null>;
  /** Nur Ort und Änderungszeit (billig; für Rechte und Konsistenzprüfung). */
  scope(sourceId: string, db?: Prisma.TransactionClient): Promise<SourceScope | null>;
  /** Titel und Link für Suchtreffer. Fehlende Ids fehlen in der Map. */
  describe(sourceIds: readonly string[]): Promise<Map<string, SourceDescription>>;
}

const registry = new Map<SourceType, SourceProvider>();

export function registerSource(provider: SourceProvider): void {
  if (registry.has(provider.type) && registry.get(provider.type) !== provider) {
    throw new Error(`Quellart doppelt registriert: ${provider.type}`);
  }
  registry.set(provider.type, provider);
}

/** Quellarten, die in diesem Build eingebunden sind. */
const BUILTIN_SOURCES: SourceProvider[] = [noteSource, fileSource, diagramSource];

function ensureBuiltins() {
  for (const p of BUILTIN_SOURCES) if (!registry.has(p.type)) registry.set(p.type, p);
}

export function getSource(type: SourceType): SourceProvider {
  ensureBuiltins();
  const p = registry.get(type);
  if (!p) throw new Error(`Unbekannte Quellart: ${type}`);
  return p;
}

export function hasSource(type: SourceType): boolean {
  ensureBuiltins();
  return registry.has(type);
}

export function listSources(): SourceProvider[] {
  ensureBuiltins();
  return [...registry.values()];
}
