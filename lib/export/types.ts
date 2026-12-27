/** Typen des Exports (Plan → Archiv). Beschreibung: docs/komponenten/export.md. */

export type ExportNote = {
  id: string;
  title: string;
  version: number;
  createdAt: Date;
  updatedAt: Date;
  author: string | null;
  editor: string | null;
  /** Als Checkliste geführt (Kästchen keine Aufgaben, lib/tasks). */
  checklist: boolean;
  /** Einzeln archiviert (Regel 7b): im Kopf `archived: true`. Fehlt = nein (ältere Pläne). */
  archived?: boolean;
  /** Stichworte (lib/tags), nach Name. */
  tags: string[];
  /** Pfad im ZIP. */
  path: string;
};

export type ExportFile = {
  id: string;
  name: string;
  folder: string;
  size: number;
  sha256: string;
  updatedAt: Date;
  /** Stichworte (lib/tags), nach Name; stehen in dateien.json, die Datei selbst bleibt das Original. */
  tags: string[];
  path: string;
};

export type ExportDiagram = {
  id: string;
  title: string;
  kind: "MERMAID" | "EXCALIDRAW";
  version: number;
  updatedAt: Date;
  path: string;
  /** Pfad der gespeicherten Vorschau (PNG), falls vorhanden. */
  previewPath: string | null;
};

export type ExportBookmark = {
  id: string;
  url: string;
  title: string;
  description: string;
  createdAt: Date;
  updatedAt: Date;
  author: string | null;
  /** Stichworte (lib/tags), nach Name. */
  tags: string[];
  /** Einzeln archiviert (Regel 7b); in links.json `archived: true`. */
  archived?: boolean;
};

export type ExportTask = {
  id: string;
  noteId: string;
  text: string;
  done: boolean;
  dueDate: Date | null;
  dueTime: string | null;
  mentions: string[];
};

/** Anmerkung zu einer Aufgabe; Inhalt lädt erst das Öffnen von `aufgaben.md` (Plan enthält nur Metadaten). */
export type ExportRemark = {
  /** null = verwaist: Die Aufgabenzeile gibt es in der Notiz nicht mehr. */
  taskId: string | null;
  noteId: string;
  taskText: string;
  content: string;
};

export type ExportRepo = {
  name: string;
  slug: string;
  kind: "HOSTED" | "MIRROR";
  description: string;
  defaultBranch: string;
  cloneUrl: string;
  /** Nur Spiegel: Quelle. */
  remoteUrl: string | null;
};

/** Ein Ort im Archiv: das Projekt selbst oder ein Topic. */
export type ExportPlace = {
  topicId: string | null;
  name: string;
  slug: string;
  description: string;
  /** Ordner im ZIP ("" = Wurzel). */
  dir: string;
  /** Archiviertes Topic (Regel 7a) — im README genannt; Inhalte werden wie im archivierten Projekt mit exportiert. */
  archived?: boolean;
  notes: ExportNote[];
  files: ExportFile[];
  diagrams: ExportDiagram[];
  bookmarks: ExportBookmark[];
  tasks: ExportTask[];
  /** Anmerkungen zu Aufgaben (Ids), auch verwaiste. */
  remarkIds: string[];
  repos: ExportRepo[];
  /** Pfade der festen Dateien dieses Orts (nur wenn es Inhalte gibt). */
  linksMd: string | null;
  linksJson: string | null;
  /** Stichworte der Dateien — nur, wenn mindestens eine welche hat. */
  filesJson: string | null;
  tasksMd: string | null;
  reposMd: string | null;
};

export type ExportCounts = {
  notes: number;
  files: number;
  bookmarks: number;
  diagrams: number;
  tasks: number;
  repos: number;
  topics: number;
};

export type ExportPlan = {
  scope: "project" | "topic";
  project: { id: string; slug: string; name: string };
  topic: { id: string; slug: string; name: string } | null;
  createdAt: Date;
  /** Download-Dateiname, z. B. digital-brain-haus-2026-11-29.zip. */
  fileName: string;
  places: ExportPlace[];
  counts: ExportCounts;
  /** Geschätzte Größe der Inhalte vor dem Komprimieren (Bytes). */
  estimatedBytes: number;
  /** Zahl der Einträge im ZIP. */
  entries: number;
  /** Projekt-Wurzel ausgelassen (nur Topic-Rechte). */
  rootOmitted: boolean;
  /** Herkünfte der App für absolute Verweise (AUTH_URL/PUBLIC_URL). */
  origins: string[];
};
