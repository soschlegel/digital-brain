/**
 * Grafiken (Mermaid, Excalidraw) mit Versionen — Dienste mit Akteur.
 *
 * Jede Funktion nimmt einen `Actor` (Web-Sitzung oder API-Key), prüft über
 * `lib/access` (`requireContentRole`), prüft Eingaben mit zod und schreibt
 * Änderungen samt AuditLog in EINER Transaktion. Gedacht für Server Actions,
 * Route-Handler und den MCP-Server.
 *
 * Rechte: lesen (Liste, Inhalt, Versionen, Vorschau) ab VIEWER; anlegen,
 * ändern, umbenennen, verschieben, löschen, wiederherstellen ab EDITOR
 * (API-Key mit READ-Scope also nie). Unsichtbares → NotFoundError (404),
 * sichtbar aber zu wenig Recht → AccessDeniedError (403).
 *
 * Versionen: Jede inhaltliche Speicherung erhöht `Diagram.version` und legt
 * eine `DiagramVersion` mit Inhalt, Titel und Autor an. Identischer Inhalt
 * (nach Normalisierung) erzeugt keine. Umbenennen/Verschieben sind keine
 * inhaltlichen Änderungen. Wiederherstellen legt eine NEUE Version mit dem
 * alten Inhalt an.
 *
 * Automatisches Speichern (nur Web-Sitzung, `autosave: true`): Ist die
 * letzte Version selbst automatisch gespeichert, vom selben Autor und
 * jünger als AUTOSAVE_COALESCE_MS, wird sie ERSETZT statt eine neue
 * anzulegen. Die Versionsnummer steigt trotzdem (die ersetzte Version
 * bekommt die neue Nummer) — so erkennen `baseVersion`-Prüfungen anderer
 * Tabs und des MCP-Servers jede Änderung; in der Versionsliste entstehen
 * dadurch Lücken. Explizites Speichern, Wiederherstellen und Änderungen über
 * API-Keys legen immer eine neue Version an.
 */
import type { DiagramKind, MemberRole } from "@/lib/generated/prisma/client";
import { Prisma } from "@/lib/generated/prisma/client";
import { z } from "zod";

import { readableWhereAtPlaces, requireContentRole, type Actor } from "@/lib/access";
import { audit, auditAutosave } from "@/lib/audit";
import { onePlace, type ListPlaces, type PlacesPage } from "@/lib/content/list-places";
import { bulkDetails, crossesProject, lockAtPlace, moveDetails, resolveCrossProjectTarget, type MoveOptions, type MovePlan, type MoveTarget } from "@/lib/content/move";
import { ConflictError, NotFoundError, ValidationError } from "@/lib/errors";
import { inboxListWhere, type InboxStatus } from "@/lib/inbox/service";
import { readPage, type ListPage } from "@/lib/pages";
import { prisma } from "@/lib/prisma";
import { moveIndex, removeIndex, requestIndex } from "@/lib/rag/indexing";
import { publish } from "@/lib/realtime/events";
import { auditPublicSharesOnDelete, endPublicSharesOnMove } from "@/lib/shares/service";

import { EMPTY_EXCALIDRAW_SCENE, checkPreviewPng, kindSchema, normalizeDiagramContent, titleSchema } from "./content";
import { publishDiagramMoved } from "./events";
import { DEFAULT_MERMAID_TEMPLATE, mermaidTemplate } from "./templates";

// ---------------------------------------------------------------------------
// Typen
// ---------------------------------------------------------------------------

/** Ort einer Grafik: am Projekt (`topicId` null/fehlt) oder an einem Topic. */
export type DiagramTarget = { projectId: string; topicId?: string | null };

export type DiagramAuthor = { id: string; name: string | null; email: string };

/** Grafik ohne Inhalt (für Listen). */
export type DiagramSummary = {
  id: string;
  projectId: string;
  topicId: string | null;
  title: string;
  kind: DiagramKind;
  /** Aktuelle Versionsnummer (1 = angelegt). */
  version: number;
  /** Es gibt ein gespeichertes Vorschaubild zum aktuellen Stand. */
  hasPreview: boolean;
  createdAt: Date;
  updatedAt: Date;
  /** Nur aus `pageDiagrams`: Quelltext von Mermaid-Grafiken (für Vorschauen). */
  mermaidSource?: string;
};

/** Grafik mit Inhalt und der wirksamen Rolle des Akteurs. */
export type DiagramDetail = DiagramSummary & {
  /** Mermaid-Quelltext bzw. Excalidraw-Szene (JSON-Text). */
  content: string;
  createdBy: DiagramAuthor | null;
  role: MemberRole;
  /** Akteur darf speichern (mindestens EDITOR). */
  canEdit: boolean;
};

export type DiagramVersionSummary = {
  version: number;
  title: string;
  createdAt: Date;
  /** Letzte Änderung (zusammengefasste automatische Stände: später als createdAt). */
  updatedAt: Date;
  /** Automatisch gespeichert (kann noch durch weitere automatische Stände ersetzt werden). */
  autosave: boolean;
  author: DiagramAuthor | null;
};

export type DiagramVersionDetail = DiagramVersionSummary & { diagramId: string; kind: DiagramKind; content: string };

// ---------------------------------------------------------------------------
// Eingaben
// ---------------------------------------------------------------------------

const idSchema = z.string().min(1).max(100);

export const createDiagramInput = z.object({
  projectId: idSchema,
  topicId: idSchema.nullish(),
  title: titleSchema,
  kind: kindSchema,
  /** Anfangsinhalt; fehlt er: Vorlage (Mermaid) bzw. leere Szene (Excalidraw). */
  content: z.string().optional(),
  /** Nur Mermaid, ohne `content`: Id aus MERMAID_TEMPLATES. */
  template: z.string().max(50).optional(),
});
export type CreateDiagramInput = z.input<typeof createDiagramInput>;

export const updateDiagramContentInput = z.object({
  content: z.string(),
  /**
   * Version, auf der die Änderung beruht. Weicht sie vom aktuellen Stand ab,
   * gibt es einen ConflictError statt stillen Überschreibens. Weglassen =
   * letzter gewinnt.
   */
  baseVersion: z.number().int().min(1).optional(),
  /** Vorschaubild (PNG) zum neuen Stand; null/fehlend = Vorschau verwerfen. */
  previewPng: z.custom<Uint8Array>((v) => v instanceof Uint8Array, "Vorschaubild ungültig.").nullish(),
  /**
   * Automatisch gespeichert (Editor, Zeichenpause). Darf die letzte
   * automatische Version desselben Autors ersetzen; wirkt nur bei
   * Web-Sitzungen. Fehlt/false = explizit (immer neue Version).
   */
  autosave: z.boolean().optional(),
});

/** Zeitfenster, in dem automatische Stände die letzte Version ersetzen (ab deren Anlage). */
export const AUTOSAVE_COALESCE_MS = 10 * 60_000;
export type UpdateDiagramContentInput = z.input<typeof updateDiagramContentInput>;

// ---------------------------------------------------------------------------
// Interne Helfer
// ---------------------------------------------------------------------------

const authorSelect = { select: { id: true, name: true, email: true } } as const;

const summarySelect = {
  id: true,
  projectId: true,
  topicId: true,
  title: true,
  kind: true,
  version: true,
  createdAt: true,
  updatedAt: true,
} as const;

/**
 * Nach jeder Änderung an einer Grafik (anlegen, Inhalt, Titel, Ort, löschen).
 * Hält den Suchindex nach: Beim Löschen verschwinden die Chunks sofort.
 * Sonst wird zuerst der Ort der vorhandenen Chunks nachgezogen (danach
 * filtert die Rechteprüfung — das darf nicht auf den Job warten), dann der
 * Index-Job eingestellt.
 */
export async function afterDiagramChange(change: {
  type: "upsert" | "delete";
  diagramId: string;
  projectId: string;
  topicId: string | null;
}): Promise<void> {
  if (change.type === "delete") {
    await removeIndex("DIAGRAM", change.diagramId);
    return;
  }
  await moveIndex("DIAGRAM", change.diagramId, { projectId: change.projectId, topicId: change.topicId });
  await requestIndex("DIAGRAM", change.diagramId);
}

async function hasPreview(id: string): Promise<boolean> {
  return (await prisma.diagram.count({ where: { id, previewPng: { not: null } } })) > 0;
}

/** Lädt eine Grafik (ohne Inhalt) und prüft das Recht an ihrem Ort. */
async function loadWithRole(actor: Actor, diagramId: string, min: MemberRole) {
  const id = idSchema.parse(diagramId);
  const diagram = await prisma.diagram.findUnique({ where: { id }, select: { ...summarySelect, createdBy: authorSelect } });
  if (!diagram) throw new NotFoundError("Grafik nicht gefunden.");
  const role = await requireContentRole(actor, { projectId: diagram.projectId, topicId: diagram.topicId }, min);
  return { diagram, role };
}

/** Wie loadWithRole, zusätzlich mit Inhalt. */
async function loadWithContent(actor: Actor, diagramId: string, min: MemberRole) {
  const { diagram, role } = await loadWithRole(actor, diagramId, min);
  const row = await prisma.diagram.findUniqueOrThrow({ where: { id: diagram.id }, select: { content: true } });
  return { diagram: { ...diagram, content: row.content }, role };
}

function isUniqueViolation(err: unknown): boolean {
  return err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002";
}

const CONFLICT = "Die Grafik wurde inzwischen geändert. Bitte neu laden.";

/**
 * Speichert einen neuen Inhalt als neue Version (gemeinsam für Ändern und
 * Wiederherstellen). `content` muss bereits normalisiert sein.
 */
async function saveNewVersion(
  actor: Actor,
  current: { id: string; projectId: string; topicId: string | null; title: string; version: number },
  content: string,
  preview: Uint8Array | null,
  auditAction: string,
  details: Prisma.InputJsonObject,
  opts: { autosave?: boolean; now?: Date } = {},
): Promise<{ version: number; coalesced: boolean }> {
  const next = current.version + 1;
  const now = opts.now ?? new Date();
  let coalesced = false;
  try {
    await prisma.$transaction(async (tx) => {
      // Optimistische Sperre: nur wenn niemand dazwischen gespeichert hat.
      const res = await tx.diagram.updateMany({
        where: { id: current.id, version: current.version },
        data: { content, version: next, previewPng: preview ? Buffer.from(preview) : null },
      });
      if (res.count !== 1) throw new ConflictError(CONFLICT);
      if (opts.autosave) {
        // Letzte Version ersetzen (sie bekommt die neue Nummer), wenn sie
        // selbst automatisch, vom selben Autor und jung genug ist.
        const replaced = await tx.diagramVersion.updateMany({
          where: {
            diagramId: current.id,
            version: current.version,
            autosave: true,
            authorId: actor.userId,
            createdAt: { gte: new Date(now.getTime() - AUTOSAVE_COALESCE_MS) },
          },
          data: { version: next, title: current.title, content, updatedAt: now },
        });
        coalesced = replaced.count === 1;
      }
      if (!coalesced) {
        await tx.diagramVersion.create({
          data: { diagramId: current.id, version: next, title: current.title, content, authorId: actor.userId, autosave: Boolean(opts.autosave) },
        });
      }
      await publish("diagram.updated", { diagramId: current.id, projectId: current.projectId, topicId: current.topicId, version: next }, tx);
      const entry = {
        actor,
        action: auditAction,
        entityType: "Diagram",
        entityId: current.id,
        projectId: current.projectId,
        topicId: current.topicId,
        details: { ...details, version: next },
      };
      // Wie die Versionen: Ein ersetzender Stand schreibt den Eintrag des ersetzten fort.
      if (opts.autosave) await auditAutosave(entry, { replacedVersion: coalesced ? current.version : null, now }, tx);
      else await audit(entry, tx);
    });
  } catch (err) {
    if (isUniqueViolation(err)) throw new ConflictError(CONFLICT);
    throw err;
  }
  return { version: next, coalesced };
}

// ---------------------------------------------------------------------------
// Lesen
// ---------------------------------------------------------------------------

/**
 * Karten je Seite der Übersicht. Weniger als in den Zeilenlisten: Jede Karte
 * zeichnet ihre Vorschau im Browser (Mermaid) bzw. lädt ein Bild. 24 füllt
 * volle Reihen bei zwei wie bei drei Spalten.
 */
export const DIAGRAM_PAGE_SIZE = 24;

/**
 * Eine Seite der Grafiken GENAU an einem Ort (am Projekt ohne Topic bzw. an
 * einem Topic), zuletzt geänderte zuerst, mit allem, was eine Karte zeigt.
 * Mindestens VIEWER am Ort. Der Quelltext kommt nur für die Mermaid-Grafiken
 * dieser Seite aus der Datenbank (Excalidraw-Szenen nie, sie sind groß und
 * haben ein eigenes Vorschaubild). `inbox` nur an einem Eingang (sonst leer).
 */
export async function pageDiagrams(actor: Actor, target: DiagramTarget, opts: { page?: number; inbox?: InboxStatus } = {}): Promise<ListPage<DiagramSummary>> {
  const page = await readPage(opts.page ?? 1, DIAGRAM_PAGE_SIZE, (w) => listDiagramsAtPlaces(actor, onePlace(target, w), { inbox: opts.inbox }));
  const idsOf = (kind: DiagramKind) => page.items.filter((d) => d.kind === kind).map((d) => d.id);
  const mermaid = idsOf("MERMAID");
  const [sources, previews] = await Promise.all([
    mermaid.length ? prisma.diagram.findMany({ where: { id: { in: mermaid } }, select: { id: true, content: true } }) : [],
    page.items.length ? prisma.diagram.findMany({ where: { id: { in: page.items.map((d) => d.id) }, previewPng: { not: null } }, select: { id: true } }) : [],
  ]);
  const sourceOf = new Map(sources.map((s) => [s.id, s.content]));
  const withPreview = new Set(previews.map((r) => r.id));
  return {
    ...page,
    items: page.items.map((d) => ({ ...d, hasPreview: withPreview.has(d.id), ...(d.kind === "MERMAID" ? { mermaidSource: sourceOf.get(d.id) ?? "" } : {}) })),
  };
}

/**
 * Grafiken an mehreren Orten eines Projekts in einer Abfrage, sortiert wie
 * `pageDiagrams` und geblättert in der Datenbank (MCP `list_diagrams`).
 * Rechte: VIEWER je Ort (`readableWhereAtPlaces`). Ohne
 * Vorschau-Kennzeichen und Mermaid-Quelltext.
 */
export async function listDiagramsAtPlaces(
  actor: Actor,
  places: ListPlaces,
  opts: { inbox?: InboxStatus } = {},
): Promise<PlacesPage<Prisma.DiagramGetPayload<{ select: typeof summarySelect }>>> {
  if (places.topicIds.length === 0) return { items: [], total: 0 };
  // Eingang-Filter (lib/inbox) steht unter AND: immer nur als Schnittmenge mit den lesbaren Orten.
  const where: Prisma.DiagramWhereInput = {
    AND: [await readableWhereAtPlaces(actor, idSchema.parse(places.projectId), places.topicIds), (await inboxListWhere("diagram", places.projectId, places.topicIds, opts.inbox)) ?? {}],
  };
  const [items, total] = await Promise.all([
    prisma.diagram.findMany({ where, orderBy: [{ updatedAt: "desc" }, { id: "asc" }], skip: places.skip, take: places.take, select: summarySelect }),
    prisma.diagram.count({ where }),
  ]);
  return { items, total };
}

/** Eine Grafik mit Inhalt. Mindestens VIEWER. */
export async function getDiagram(actor: Actor, diagramId: string): Promise<DiagramDetail> {
  const { diagram, role } = await loadWithContent(actor, diagramId, "VIEWER");
  return {
    ...diagram,
    hasPreview: await hasPreview(diagram.id),
    role,
    canEdit: role === "EDITOR" || role === "MANAGER",
  };
}

/** Vorschaubild (PNG) des aktuellen Stands oder null. Mindestens VIEWER. */
export async function getDiagramPreview(actor: Actor, diagramId: string): Promise<Uint8Array | null> {
  const { diagram } = await loadWithRole(actor, diagramId, "VIEWER");
  const row = await prisma.diagram.findUnique({ where: { id: diagram.id }, select: { previewPng: true } });
  return row?.previewPng ? new Uint8Array(row.previewPng) : null;
}

/** Versionen, neueste zuerst. Mindestens VIEWER. */
export async function listDiagramVersions(actor: Actor, diagramId: string): Promise<DiagramVersionSummary[]> {
  const { diagram } = await loadWithRole(actor, diagramId, "VIEWER");
  return prisma.diagramVersion.findMany({
    where: { diagramId: diagram.id },
    orderBy: { version: "desc" },
    select: { version: true, title: true, createdAt: true, updatedAt: true, autosave: true, author: authorSelect },
  });
}

/** Eine Version mit Inhalt. Mindestens VIEWER. */
export async function getDiagramVersion(actor: Actor, diagramId: string, version: number): Promise<DiagramVersionDetail> {
  const { diagram } = await loadWithRole(actor, diagramId, "VIEWER");
  const v = await prisma.diagramVersion.findUnique({
    where: { diagramId_version: { diagramId: diagram.id, version: z.number().int().min(1).parse(version) } },
    select: { version: true, title: true, createdAt: true, updatedAt: true, autosave: true, content: true, author: authorSelect },
  });
  if (!v) throw new NotFoundError("Version nicht gefunden.");
  return { ...v, diagramId: diagram.id, kind: diagram.kind };
}

// ---------------------------------------------------------------------------
// Schreiben
// ---------------------------------------------------------------------------

/** Legt eine Grafik samt Version 1 an. Mindestens EDITOR am Ort. */
export async function createDiagram(actor: Actor, raw: CreateDiagramInput): Promise<DiagramSummary> {
  const input = createDiagramInput.parse(raw);
  const topicId = input.topicId ?? null;
  await requireContentRole(actor, { projectId: input.projectId, topicId }, "EDITOR");
  let content: string;
  if (input.content !== undefined) {
    content = normalizeDiagramContent(input.kind, input.content);
  } else if (input.kind === "MERMAID") {
    const tpl = input.template ? mermaidTemplate(input.template) : DEFAULT_MERMAID_TEMPLATE;
    if (!tpl) throw new ValidationError("Unbekannte Vorlage.");
    content = tpl.source;
  } else {
    content = EMPTY_EXCALIDRAW_SCENE;
  }
  const created = await prisma.$transaction(async (tx) => {
    const d = await tx.diagram.create({
      data: { projectId: input.projectId, topicId, title: input.title, kind: input.kind, content, version: 1, createdById: actor.userId },
      select: summarySelect,
    });
    await tx.diagramVersion.create({ data: { diagramId: d.id, version: 1, title: d.title, content, authorId: actor.userId } });
    await publish("diagram.created", { diagramId: d.id, projectId: d.projectId, topicId, version: 1 }, tx);
    await audit(
      { actor, action: "diagram.create", entityType: "Diagram", entityId: d.id, projectId: d.projectId, topicId, details: { title: d.title, kind: d.kind } },
      tx,
    );
    return d;
  });
  await afterDiagramChange({ type: "upsert", diagramId: created.id, projectId: created.projectId, topicId }); // Index: neu
  return { ...created, hasPreview: false };
}

/**
 * Speichert einen neuen Inhalt. Mindestens EDITOR. Identischer Inhalt →
 * keine neue Version (`changed: false`; ein mitgeschicktes Vorschaubild wird
 * trotzdem übernommen; explizites Speichern macht dabei eine eigene
 * automatische letzte Version zu einer festen). Liefert die aktuelle
 * Versionsnummer und ob die letzte (automatische) Version ersetzt wurde.
 */
export async function updateDiagramContent(
  actor: Actor,
  diagramId: string,
  raw: UpdateDiagramContentInput,
): Promise<{ version: number; changed: boolean; coalesced: boolean }> {
  const input = updateDiagramContentInput.parse(raw);
  const { diagram } = await loadWithContent(actor, diagramId, "EDITOR");
  const content = normalizeDiagramContent(diagram.kind, input.content);
  const preview = input.previewPng ? checkPreviewPng(input.previewPng) : null;
  // Zusammenfassen nur für Menschen im Editor — API-Keys (MCP) legen immer an.
  const autosave = Boolean(input.autosave) && actor.kind === "session";
  if (content === diagram.content) {
    if (preview) await prisma.diagram.update({ where: { id: diagram.id }, data: { previewPng: Buffer.from(preview) } });
    if (!input.autosave) {
      await prisma.diagramVersion.updateMany({
        where: { diagramId: diagram.id, version: diagram.version, autosave: true, authorId: actor.userId },
        data: { autosave: false },
      });
    }
    return { version: diagram.version, changed: false, coalesced: false };
  }
  if (input.baseVersion !== undefined && input.baseVersion !== diagram.version) throw new ConflictError(CONFLICT);
  const saved = await saveNewVersion(actor, diagram, content, preview, "diagram.update", { size: content.length }, { autosave });
  await afterDiagramChange({ type: "upsert", diagramId: diagram.id, projectId: diagram.projectId, topicId: diagram.topicId }); // Index: Inhalt neu
  return { version: saved.version, changed: true, coalesced: saved.coalesced };
}

/**
 * Stellt eine ältere Version wieder her: legt eine NEUE Version mit deren
 * Inhalt an (der Titel bleibt). Mindestens EDITOR. Gleicht der Inhalt dem
 * aktuellen, passiert nichts (`changed: false`). Die Vorschau wird verworfen.
 */
export async function restoreDiagramVersion(actor: Actor, diagramId: string, version: number): Promise<{ version: number; changed: boolean }> {
  const { diagram } = await loadWithContent(actor, diagramId, "EDITOR");
  const old = await prisma.diagramVersion.findUnique({
    where: { diagramId_version: { diagramId: diagram.id, version: z.number().int().min(1).parse(version) } },
    select: { content: true },
  });
  if (!old) throw new NotFoundError("Version nicht gefunden.");
  if (old.content === diagram.content) return { version: diagram.version, changed: false };
  const next = await saveNewVersion(actor, diagram, old.content, null, "diagram.restore", { fromVersion: version });
  await afterDiagramChange({ type: "upsert", diagramId: diagram.id, projectId: diagram.projectId, topicId: diagram.topicId }); // Index: Inhalt neu
  return { version: next.version, changed: true };
}

/**
 * Setzt nur das Vorschaubild des aktuellen Stands (z. B. nachträglich im
 * Browser erzeugt). Mindestens EDITOR. Keine neue Version, kein Ereignis,
 * `updatedAt` bleibt (die Grafik wurde inhaltlich nicht geändert).
 *
 * Mit `forVersion` nur, wenn die Grafik noch genau diese Version hat — ein
 * Bild zu einem älteren Stand landet nie am neueren. Mit `onlyIfMissing`
 * nur, wenn noch keine Vorschau da ist (Nachholen durch mehrere Betrachter
 * gleichzeitig: der erste gewinnt, niemand überschreibt). Liefert, ob
 * gespeichert wurde.
 */
export async function setDiagramPreview(
  actor: Actor,
  diagramId: string,
  png: Uint8Array | null,
  opts: { forVersion?: number; onlyIfMissing?: boolean } = {},
): Promise<boolean> {
  const { diagram } = await loadWithRole(actor, diagramId, "EDITOR");
  const preview = png ? checkPreviewPng(png) : null;
  if (preview && diagram.kind !== "EXCALIDRAW") throw new ValidationError("Vorschaubilder gibt es nur für Excalidraw.");
  const forVersion = opts.forVersion === undefined ? undefined : z.number().int().min(1).parse(opts.forVersion);
  const res = await prisma.diagram.updateMany({
    where: {
      id: diagram.id,
      ...(forVersion !== undefined ? { version: forVersion } : {}),
      ...(opts.onlyIfMissing ? { previewPng: null } : {}),
    },
    // updatedAt ausdrücklich behalten (Prisma setzte sonst „jetzt“; Listen sortieren danach).
    data: { previewPng: preview ? Buffer.from(preview) : null, updatedAt: diagram.updatedAt },
  });
  return res.count === 1;
}

/** Umbenennen (keine neue Version). Mindestens EDITOR. */
export async function renameDiagram(actor: Actor, diagramId: string, title: string): Promise<void> {
  const { diagram } = await loadWithRole(actor, diagramId, "EDITOR");
  const newTitle = titleSchema.parse(title);
  if (newTitle === diagram.title) return;
  await prisma.$transaction(async (tx) => {
    await tx.diagram.update({ where: { id: diagram.id }, data: { title: newTitle } });
    await publish("diagram.updated", { diagramId: diagram.id, projectId: diagram.projectId, topicId: diagram.topicId, version: diagram.version }, tx);
    await audit(
      {
        actor,
        action: "diagram.rename",
        entityType: "Diagram",
        entityId: diagram.id,
        projectId: diagram.projectId,
        topicId: diagram.topicId,
        details: { from: diagram.title, to: newTitle },
      },
      tx,
    );
  });
  await afterDiagramChange({ type: "upsert", diagramId: diagram.id, projectId: diagram.projectId, topicId: diagram.topicId }); // Index: Titel neu
}

/**
 * Prüfungen des Verschiebens ohne Änderung — gemeinsam für `moveDiagram`
 * und die Vorschau des Sammel-Verschiebens (lib/content/move-many.ts).
 * `to` null = liegt schon dort.
 */
export async function planDiagramMove(actor: Actor, diagramId: string, target: string | null | MoveTarget) {
  const { diagram } = await loadWithRole(actor, diagramId, "EDITOR");
  const from = { projectId: diagram.projectId, topicId: diagram.topicId };
  const wanted: MoveTarget = target !== null && typeof target === "object" ? target : { topicId: target };
  if (crossesProject(from, wanted)) return { item: diagram, from, to: await resolveCrossProjectTarget(actor, wanted) } satisfies MovePlan<typeof diagram>;
  const topicId = wanted.topicId ? idSchema.parse(wanted.topicId) : null;
  if (topicId === diagram.topicId) return { item: diagram, from, to: null } satisfies MovePlan<typeof diagram>;
  // requireContentRole prüft auch, dass das Topic zum Projekt gehört (sonst 404).
  await requireContentRole(actor, { projectId: diagram.projectId, topicId }, "EDITOR");
  return { item: diagram, from, to: { projectId: diagram.projectId, topicId } } satisfies MovePlan<typeof diagram>;
}

/**
 * Verschiebt eine Grafik innerhalb ihres Projekts an ein anderes Topic
 * (`topicId`) oder direkt ans Projekt (`null`). Mindestens EDITOR an Quelle
 * UND Ziel; ein Topic eines anderen Projekts gilt als nicht gefunden.
 *
 * Statt der Topic-Id auch ein Ziel `{ projectId, topicId }`: mit anderem
 * Projekt wandert die Grafik über die Projektgrenze (lib/content/move.ts) —
 * Versionen und Vorschaubild hängen an ihr, die Suchabschnitte wechseln in
 * derselben Transaktion den Ort.
 */
export async function moveDiagram(actor: Actor, diagramId: string, target: string | null | MoveTarget, opts: MoveOptions = {}): Promise<{ projectId: string; topicId: string | null }> {
  const { item: diagram, from, to: planned } = await planDiagramMove(actor, diagramId, target);
  if (!planned) return from;
  const to = planned;
  await prisma.$transaction(async (tx) => {
    await lockAtPlace(tx, "diagram", diagram.id, from, opts);
    // Anderer Ort = einsortiert: der Gesichtet-Vermerk des Eingangs verfällt (lib/inbox).
    await tx.diagram.update({ where: { id: diagram.id }, data: { projectId: to.projectId, topicId: to.topicId, inboxReviewedAt: null, inboxReviewedById: null } });
    // Suchabschnitte in derselben Transaktion: der Rechtefilter stimmt sofort.
    await moveIndex("DIAGRAM", diagram.id, to, tx);
    await endPublicSharesOnMove(tx, "DIAGRAM", diagram.id, actor);
    await publishDiagramMoved(diagram.id, from, to, tx);
    await audit(
      {
        actor,
        action: "diagram.move",
        entityType: "Diagram",
        entityId: diagram.id,
        projectId: to.projectId,
        topicId: to.topicId,
        details: moveDetails(from, to, bulkDetails(opts)),
      },
      tx,
    );
  });
  await afterDiagramChange({ type: "upsert", diagramId: diagram.id, ...to }); // Index neu einstellen
  return to;
}

/** Löscht eine Grafik samt Versionen. Mindestens EDITOR. */
export async function deleteDiagram(actor: Actor, diagramId: string): Promise<void> {
  const { diagram } = await loadWithRole(actor, diagramId, "EDITOR");
  await prisma.$transaction(async (tx) => {
    await auditPublicSharesOnDelete(tx, "DIAGRAM", diagram.id, actor);
    await tx.diagram.delete({ where: { id: diagram.id } });
    await publish("diagram.deleted", { diagramId: diagram.id, projectId: diagram.projectId, topicId: diagram.topicId }, tx);
    await audit(
      {
        actor,
        action: "diagram.delete",
        entityType: "Diagram",
        entityId: diagram.id,
        projectId: diagram.projectId,
        topicId: diagram.topicId,
        details: { title: diagram.title, kind: diagram.kind, version: diagram.version },
      },
      tx,
    );
  });
  await afterDiagramChange({ type: "delete", diagramId: diagram.id, projectId: diagram.projectId, topicId: diagram.topicId }); // Index: entfernen
}
