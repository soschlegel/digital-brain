/**
 * Quellen-Registry der Indexierung.
 *
 * Jede Quellart (`sourceType`: NOTE, FILE, DIAGRAM, REPO, BOOKMARK) meldet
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
import type { ChunkSourceType, Prisma } from "@/lib/generated/prisma/client";

import { bookmarkSource } from "@/lib/bookmarks/source";
import { fileSource, noteSource } from "@/lib/content/sources";
import { diagramSource } from "@/lib/diagrams/source";
import { repoSource } from "@/lib/git/index-source";

import type { DocumentMeta, ExtractedDocument } from "./extract";

export type SourceType = ChunkSourceType;

export type ExtractInsight = {
  /** Eckdaten aus der Datei selbst (PDF-Metadaten). */
  meta?: DocumentMeta;
  /** Scan: (fast) keine Textebene — Kandidat für die Texterkennung. */
  scan?: boolean;
  /** Seiten (ab 1), denen die Textebene fehlt — nur PDF. */
  emptyPages?: number[];
  /** Seiten ohne Textebene in einem PDF, das kein Scan ist: werden nicht gelesen. */
  skippedPages?: number;
  /** Der Text stammt (teilweise) aus der Texterkennung. */
  ocr?: boolean;
};

/** Wo eine Quelle hängt — danach filtert die Rechteprüfung die Chunks. */
export type SourceScope = {
  projectId: string;
  topicId: string | null;
  updatedAt: Date;
  /** Nur einzeln archivierbare Quellen (Notiz, Link; Regel 7b): seit wann archiviert, sonst null/fehlt. */
  archivedAt?: Date | null;
};

export type LoadedSource = SourceScope & {
  title: string;
  /** Zusätzliche Angaben, die jeder Chunk in `metadata.source` mitträgt (klein halten). */
  metadata?: Prisma.InputJsonObject;
  /** Angaben aus dem Textauszug für die Erstauswertung (lib/insights) und die Texterkennung (lib/ocr). */
  insight?: ExtractInsight;
} & (
    | {
        document: ExtractedDocument;
        truncated?: boolean;
        /**
         * Zusätzlich ein Transkript mit Zeitmarken (z. B. YouTube-Untertitel an
         * einem Link) — eigene Chunks mit `time`, hinter denen des Dokuments.
         */
        transcript?: Array<{ start: number; end: number; text: string }>;
      }
    /** Kein Textauszug möglich (z. B. Bild) — Status „nicht indexierbar“, kein Fehler. */
    | { unsupported: string }
  );

export type SourceDescription = {
  title: string;
  /** Adresse in der Web-Oberfläche. */
  href: string;
  projectId: string;
  topicId: string | null;
  /** Die Quelle selbst ist archiviert (Notiz, Link; Regel 7b) — Suche und „Ähnliches“ stellen sie nach hinten. */
  archived?: boolean;
};

export type SourceIndexOptions = {
  signal?: AbortSignal;
  log?: (msg: string) => void;
  /** Nur für Tests: Embeddings ersetzen. */
  embed?: (passages: string[]) => Promise<number[][]>;
};

export type SourceIndexOutcome =
  | { result: "indexed"; chunks: number }
  | { result: "unsupported"; reason: string }
  | { result: "gone" }
  | { result: "stale" };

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
  /**
   * Optional: eigener Index-Lauf statt „load → zerlegen → einbetten → alle
   * Chunks ersetzen“ (z. B. Repos: dateiweise und inkrementell). Schreibt
   * Chunks, Status und Ereignis selbst; `runIndexJob` ruft dann nur dies.
   */
  index?(sourceId: string, opts: SourceIndexOptions): Promise<SourceIndexOutcome>;
  /**
   * Optional: Titel und Link je Chunk (z. B. Datei und Zeilen im Repo) statt
   * je Quelle. Die Suche begrenzt Treffer dann je Quelle UND Pfad.
   */
  describeChunk?(source: SourceDescription, chunk: { sourcePath: string | null; metadata: Record<string, unknown> }): { title: string; href: string };
}

const registry = new Map<SourceType, SourceProvider>();

export function registerSource(provider: SourceProvider): void {
  if (registry.has(provider.type) && registry.get(provider.type) !== provider) {
    throw new Error(`Quellart doppelt registriert: ${provider.type}`);
  }
  registry.set(provider.type, provider);
}

/** Quellarten, die in diesem Build eingebunden sind. */
const BUILTIN_SOURCES: SourceProvider[] = [noteSource, fileSource, diagramSource, repoSource, bookmarkSource];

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
