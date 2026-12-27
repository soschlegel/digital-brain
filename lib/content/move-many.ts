/**
 * Mehrere Einträge auf einmal verschieben (Notizen, Dateien, Links,
 * Grafiken — gemischt) samt Vorschau. Beschreibung:
 * docs/komponenten/projekte-topics.md, Abschnitt „Mehrere auf einmal“.
 *
 * - Keine eigene Rechte-Logik: Jeder Eintrag läuft durch die Prüfung seines
 *   Bereichs (planNoteMove, planFileMove, planBookmarkMove, planDiagramMove —
 *   dieselben Funktionen, die moveNote & Co. vor dem Ändern aufrufen), das
 *   Ziel einmal vorab durch `requireMoveTarget` (lib/access).
 * - Vorschau und echter Lauf teilen `assessAll` (Prüfung + Folgen). Der
 *   echte Lauf ruft danach je Eintrag den vorhandenen Einzel-Dienst; jede
 *   Verschiebung ist für sich atomar, ein Fehlschlag bricht die anderen
 *   nicht ab.
 * - Anhänge: Dateien im Ordner „Notizen-Anhänge“ am alten Ort der Notiz, auf
 *   die NUR diese Notiz verweist (Tabelle NoteReference), wandern auf Wunsch
 *   mit (Standard an). Die Einbettung bleibt gültig, weil sie die Datei-Id
 *   nutzt (/api/files/<id>/content). Nutzen andere Notizen sie mit, bleiben
 *   sie, wo sie sind — die Vorschau sagt das.
 * - AuditLog: je Eintrag wie beim Einzel-Verschieben, dazu `bulk: true` und
 *   eine gemeinsame `bulkId` (mitgenommene Anhänge zusätzlich
 *   `attachmentOf`).
 */
import { randomUUID } from "node:crypto";

import { z } from "zod";

import { readableWhere, requireMoveTarget, topicsHaveOwnRoles, type Actor } from "@/lib/access";
import { planBookmarkMove, moveBookmark } from "@/lib/bookmarks/service";
import { planDiagramMove, moveDiagram } from "@/lib/diagrams/service";
import { AccessDeniedError, AppError, ArchivedProjectError, ConflictError, NotFoundError, ValidationError } from "@/lib/errors";
import { prisma } from "@/lib/prisma";
import { openPublicShareCounts, publiclySharedTopicIds } from "@/lib/shares/service";

import { moveFile, planFileMove } from "./files";
import { bookmarkHref, contentBase, diagramHref, fileHref, noteHref } from "./links";
import type { MoveOptions, MoveTarget, Place } from "./move";
import { INTO_PUBLIC_TOPIC_TEXT, type LeftAttachmentReason } from "./move-text";
import { NOTE_ATTACHMENT_FOLDER } from "./names";
import { moveNote, planNoteMove } from "./notes";

/** Höchstens so viele Einträge je Vorgang (Oberfläche und MCP). */
export const MOVE_MANY_MAX = 100;

export const MOVE_MANY_TYPES = ["note", "file", "link", "diagram"] as const;
export type MoveManyType = (typeof MOVE_MANY_TYPES)[number];

const id = z.string().min(1).max(100);

export const moveManyItem = z.object({ type: z.enum(MOVE_MANY_TYPES), id });
export type MoveManyItem = z.infer<typeof moveManyItem>;

export const moveManyInput = z.object({
  items: z.array(moveManyItem).min(1, "Bitte mindestens einen Eintrag wählen.").max(MOVE_MANY_MAX, `Höchstens ${MOVE_MANY_MAX} Einträge auf einmal.`),
  target: z.object({ projectId: id, topicId: id.nullable() }),
  /** Eingebettete Anhänge, die nur die verschobene Notiz nutzt, mitnehmen. */
  takeAttachments: z.boolean().default(true),
});
export type MoveManyInput = z.input<typeof moveManyInput>;

/** Fester Code je Ablehnung (MCP, Tests); `reason` ist der Text für Menschen. */
export type MoveManyRejectCode = "NOT_FOUND" | "FORBIDDEN" | "ARCHIVED" | "CONFLICT" | "VALIDATION" | "ERROR";

export type MoveManyEffectKind =
  | "cross-project"
  | "topic-access"
  | "private-project"
  | "public-shares-end"
  | "public-topic"
  | "attachments-move"
  | "attachment-stays"
  | "references-left"
  | "used-in-left"
  | "attachment-failed";

/** Besondere Folge eines Verschiebens — `text` deutsch für die Oberfläche. */
export type MoveManyEffect = { kind: MoveManyEffectKind; text: string; count?: number };

export type MoveManyAttachment = { id: string; name: string };
export type MoveManyStayingAttachment = MoveManyAttachment & { why: "shared" | "off" | "blocked"; reason: string };

export type MoveManyEntry = {
  type: MoveManyType;
  id: string;
  /** Titel bzw. Dateiname — null, wenn der Eintrag nicht (mehr) sichtbar ist. */
  title: string | null;
  /** Vorschau: `move` = ginge; echter Lauf: `moved` = verschoben. */
  status: "move" | "moved" | "here" | "rejected";
  code?: MoveManyRejectCode;
  reason?: string;
  effects: MoveManyEffect[];
  /** Nur Notizen mit Anhängen am alten Ort. */
  attachments?: { moving: MoveManyAttachment[]; staying: MoveManyStayingAttachment[]; moved?: MoveManyAttachment[]; failed?: Array<MoveManyAttachment & { reason: string }> };
};

export type MoveManyTarget = Place & {
  label: string;
  projectName: string;
  isPrivate: boolean;
  /** Seite des Ziel-Orts. */
  href: string;
  /** Listen am Ziel je Art (für „Öffnen“). */
  hrefs: Record<MoveManyType, string>;
};

export type MoveManyReport = {
  preview: boolean;
  /** Kennung des Vorgangs im AuditLog (nur echter Lauf). */
  bulkId: string | null;
  target: MoveManyTarget;
  entries: MoveManyEntry[];
  counts: { move: number; here: number; rejected: number; attachments: number };
};

const REF_TYPE = { note: "NOTE", file: "FILE", link: "BOOKMARK", diagram: "DIAGRAM" } as const;

function key(item: { type: string; id: string }): string {
  return `${item.type}:${item.id}`;
}

function samePlace(a: Place, b: Place): boolean {
  return a.projectId === b.projectId && (a.topicId ?? null) === (b.topicId ?? null);
}

/** Fehler eines Eintrags → fester Code und verständlicher Grund. */
export function rejectionOf(err: unknown): { code: MoveManyRejectCode; reason: string } {
  if (err instanceof ArchivedProjectError) {
    const reason =
      err.scope === "entry"
        ? "Ist archiviert — zum Verschieben erst wiederherstellen."
        : err.scope === "topic"
          ? "Liegt in einem archivierten Topic (bzw. das Ziel ist archiviert) — dort lässt sich nichts verschieben."
          : "Liegt in einem archivierten Projekt — dort lässt sich nichts verschieben.";
    return { code: "ARCHIVED", reason };
  }
  if (err instanceof AccessDeniedError) return { code: "FORBIDDEN", reason: "Am bisherigen Ort darfst du nur lesen — verschieben darf nur, wer dort bearbeiten darf." };
  if (err instanceof NotFoundError) return { code: "NOT_FOUND", reason: "Nicht gefunden — gelöscht oder für dich nicht sichtbar." };
  if (err instanceof ConflictError) return { code: "CONFLICT", reason: err.message };
  if (err instanceof ValidationError) return { code: "VALIDATION", reason: err.message };
  if (err instanceof z.ZodError) return { code: "VALIDATION", reason: "Ungültige Angabe." };
  if (err instanceof AppError) return { code: "ERROR", reason: err.message };
  return { code: "ERROR", reason: "Unerwarteter Fehler — bitte erneut versuchen." };
}

async function plan(actor: Actor, item: MoveManyItem, target: Place): Promise<{ title: string; from: Place; to: Place | null }> {
  switch (item.type) {
    case "note": {
      const p = await planNoteMove(actor, item.id, target);
      return { title: p.item.title, from: p.from, to: p.to };
    }
    case "file": {
      // Ordner bleibt (wie „Woanders ablegen“); nur der Ort wechselt.
      const p = await planFileMove(actor, item.id, { projectId: target.projectId, topicId: target.topicId });
      return { title: p.item.name, from: p.from, to: p.to };
    }
    case "link": {
      const p = await planBookmarkMove(actor, item.id, target);
      return { title: p.item.title, from: p.from, to: p.to };
    }
    case "diagram": {
      const p = await planDiagramMove(actor, item.id, target);
      return { title: p.item.title, from: p.from, to: p.to };
    }
  }
}

/** Titel nur für Lesbares (keine Auskunft über Unsichtbares). */
async function readableTitles(actor: Actor, items: MoveManyItem[]): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  if (items.length === 0) return out;
  const readable = await readableWhere(actor);
  const ids = (t: MoveManyType) => items.filter((i) => i.type === t).map((i) => i.id);
  const where = (list: string[]) => ({ AND: [readable, { id: { in: list } }] });
  const [notes, files, links, diagrams] = await Promise.all([
    ids("note").length ? prisma.note.findMany({ where: where(ids("note")), select: { id: true, title: true } }) : [],
    ids("file").length ? prisma.fileEntry.findMany({ where: where(ids("file")), select: { id: true, name: true } }) : [],
    ids("link").length ? prisma.bookmark.findMany({ where: where(ids("link")), select: { id: true, title: true } }) : [],
    ids("diagram").length ? prisma.diagram.findMany({ where: where(ids("diagram")), select: { id: true, title: true } }) : [],
  ]);
  for (const n of notes) out.set(`note:${n.id}`, n.title);
  for (const f of files) out.set(`file:${f.id}`, f.name);
  for (const l of links) out.set(`link:${l.id}`, l.title);
  for (const d of diagrams) out.set(`diagram:${d.id}`, d.title);
  return out;
}

async function resolveTarget(actor: Actor, target: Place): Promise<MoveManyTarget> {
  // Ziel einmal vorab — dieselbe Prüfung wie beim Einzel-Verschieben über
  // Projektgrenzen (EDITOR bzw. WRITE-Scope; sonst „nicht gefunden“,
  // archiviert mit eindeutiger Meldung). Gilt für alle Einträge gleich.
  await requireMoveTarget(actor, target);
  const [project, topic] = await Promise.all([
    prisma.project.findUnique({ where: { id: target.projectId }, select: { name: true, slug: true, isPrivate: true } }),
    target.topicId ? prisma.topic.findUnique({ where: { id: target.topicId }, select: { name: true, slug: true } }) : null,
  ]);
  if (!project || (target.topicId && !topic)) throw new NotFoundError("Ziel nicht gefunden.");
  const place = { projectSlug: project.slug, topicSlug: topic?.slug ?? null };
  return {
    ...target,
    label: topic ? `${project.name} › ${topic.name}` : project.name,
    projectName: project.name,
    isPrivate: project.isPrivate,
    href: contentBase(place),
    hrefs: { note: noteHref(place), file: fileHref(place), link: bookmarkHref(place), diagram: diagramHref(place) },
  };
}

function plural(n: number, one: string, many: string): string {
  return n === 1 ? one : many.replace("{n}", String(n));
}

type Planned = { item: MoveManyItem; title: string; from: Place };

/**
 * Prüfung und Folgen aller Einträge — gemeinsam für Vorschau und echten
 * Lauf. Ändert nichts.
 */
async function assessAll(actor: Actor, input: z.output<typeof moveManyInput>): Promise<{ target: MoveManyTarget; entries: MoveManyEntry[] }> {
  const target = await resolveTarget(actor, input.target);
  const to: Place = { projectId: target.projectId, topicId: target.topicId };

  // Doppelte Einträge nur einmal.
  const seen = new Set<string>();
  const items = input.items.filter((i) => (seen.has(key(i)) ? false : (seen.add(key(i)), true)));

  // 1. Prüfen je Eintrag (Rechte, Archiv, Ort) über die Dienste der Bereiche.
  const entries: MoveManyEntry[] = [];
  const planned = new Map<string, Planned>();
  const rejected: MoveManyItem[] = [];
  for (const item of items) {
    try {
      const p = await plan(actor, item, to);
      if (!p.to) entries.push({ ...item, title: p.title, status: "here", effects: [] });
      else {
        entries.push({ ...item, title: p.title, status: "move", effects: [] });
        planned.set(key(item), { item, title: p.title, from: p.from });
      }
    } catch (err) {
      entries.push({ ...item, title: null, status: "rejected", ...rejectionOf(err), effects: [] });
      rejected.push(item);
    }
  }
  const titles = await readableTitles(actor, rejected);
  for (const e of entries) if (e.status === "rejected") e.title = titles.get(key(e)) ?? null;

  // 2. Folgen — mit Wissen, was sonst noch mitwandert.
  const moving = new Set(planned.keys());
  const claimedAttachments = new Set<string>();
  const projectNames = new Map<string, string>();
  const projectName = async (pid: string) => {
    if (!projectNames.has(pid)) projectNames.set(pid, (await prisma.project.findUnique({ where: { id: pid }, select: { name: true } }))?.name ?? "?");
    return projectNames.get(pid)!;
  };
  const readable = planned.size > 0 ? await readableWhere(actor) : null;
  const intoPublicTopic = planned.size > 0 && (await publiclySharedTopicIds([to.topicId])).size > 0;
  const ownRolesCache = new Map<string, boolean>();
  const ownRoles = async (a: string | null, b: string | null) => {
    const k = `${a ?? ""}|${b ?? ""}`;
    if (!ownRolesCache.has(k)) ownRolesCache.set(k, await topicsHaveOwnRoles([a, b]));
    return ownRolesCache.get(k)!;
  };

  for (const entry of entries) {
    const p = planned.get(key(entry));
    if (!p || !readable) continue;
    const cross = p.from.projectId !== to.projectId;
    // Was am alten Ort zählt: beim Projektwechsel das ganze alte Projekt, sonst der alte Ort.
    const oldScope = cross ? { projectId: p.from.projectId } : { projectId: p.from.projectId, topicId: p.from.topicId };

    if (cross) {
      const oldName = await projectName(p.from.projectId);
      entry.effects.push({
        kind: "cross-project",
        text: `Wechselt von „${oldName}“ nach „${target.projectName}“: Danach sehen es die Mitglieder von „${target.projectName}“, nicht mehr die von „${oldName}“.`,
      });
      if (target.isPrivate) entry.effects.push({ kind: "private-project", text: `„${target.projectName}“ ist ein privates Projekt — dort sehen es nur Eigentümer und eingetragene Mitglieder, auch keine Administratoren.` });
    } else if (p.from.topicId !== to.topicId && (await ownRoles(p.from.topicId, to.topicId))) {
      // Im selben Projekt, aber an einem der beiden Orte gelten eigene Topic-Rollen:
      // Dann lesen am Ziel womöglich andere Personen als bisher.
      entry.effects.push({
        kind: "topic-access",
        text: "Am alten oder neuen Ort gelten eigene Rechte für das Topic: Danach sieht es, wer das Ziel sehen darf — das können andere sein als bisher.",
      });
    }

    if (intoPublicTopic) entry.effects.push({ kind: "public-topic", text: INTO_PUBLIC_TOPIC_TEXT });
    const shares = (await openPublicShareCounts(REF_TYPE[entry.type], [entry.id])).get(entry.id) ?? 0;
    if (shares > 0)
      entry.effects.push({
        kind: "public-shares-end",
        count: shares,
        text: plural(shares, "Der öffentliche Link erlischt — wer ihn hat, sieht danach nichts mehr.", "Die {n} öffentlichen Links erlöschen — wer sie hat, sieht danach nichts mehr."),
      });

    const movingAttachments = new Set<string>();
    if (entry.type === "note") {
      entry.attachments = await assessAttachments(actor, entry.id, p.from, to, input.takeAttachments, moving, claimedAttachments);
      for (const a of entry.attachments.moving) movingAttachments.add(a.id);
      if (entry.attachments.moving.length > 0)
        entry.effects.push({
          kind: "attachments-move",
          count: entry.attachments.moving.length,
          text: plural(
            entry.attachments.moving.length,
            `Nimmt den eingebetteten Anhang „${entry.attachments.moving[0]?.name}“ mit (Ordner „${NOTE_ATTACHMENT_FOLDER}“).`,
            `Nimmt {n} eingebettete Anhänge mit (Ordner „${NOTE_ATTACHMENT_FOLDER}“).`,
          ),
        });
      // Auch ein mitwandernder Anhang kann einzeln geteilt sein; sein Link erlischt genauso.
      const attachmentShares = [...(await openPublicShareCounts("FILE", [...movingAttachments])).values()].reduce((a, b) => a + b, 0);
      if (attachmentShares > 0)
        entry.effects.push({
          kind: "public-shares-end",
          count: attachmentShares,
          text: plural(attachmentShares, "Der öffentliche Link auf einen mitwandernden Anhang erlischt.", "{n} öffentliche Links auf mitwandernde Anhänge erlöschen."),
        });
      for (const s of entry.attachments.staying) entry.effects.push({ kind: "attachment-stays", text: s.reason });
      if (entry.attachments.moving.length === 0 && entry.attachments.staying.length === 0) delete entry.attachments;

      // Sonstige Verweise auf Inhalte am alten Ort (nur Lesbares), ohne Mitwandernde.
      const refs = await prisma.noteReference.findMany({ where: { noteId: entry.id }, select: { targetType: true, targetId: true } });
      const left = refs.filter((r) => {
        const t = Object.entries(REF_TYPE).find(([, v]) => v === r.targetType)?.[0];
        return !(t && moving.has(`${t}:${r.targetId}`)) && !movingAttachments.has(r.targetId);
      });
      const n = await countReadableAt(readable, oldScope, left);
      if (n > 0)
        entry.effects.push({
          kind: "references-left",
          count: n,
          text: `Verweist auf ${plural(n, "1 Inhalt", "{n} Inhalte")} am alten Ort (Verweise, Bilder oder Dateien) — die bleiben dort. Wer nur den neuen Ort lesen darf, sieht sie nicht.`,
        });
    }

    // Notizen am alten Ort, die auf diesen Eintrag verweisen (nur lesbare, ohne Mitwandernde).
    const usedBy = await prisma.note.count({
      where: {
        AND: [
          readable,
          oldScope,
          {
            OR: [
              { references: { some: { targetType: REF_TYPE[entry.type], targetId: entry.id } } },
              { taskRemarks: { some: { references: { some: { targetType: REF_TYPE[entry.type], targetId: entry.id } } } } },
            ],
          },
          { id: { notIn: [...moving].filter((k) => k.startsWith("note:")).map((k) => k.slice(5)) } },
        ],
      },
    });
    if (usedBy > 0)
      entry.effects.push({
        kind: "used-in-left",
        count: usedBy,
        text: `${plural(usedBy, "1 Notiz", "{n} Notizen")} am alten Ort ${usedBy === 1 ? "verweist" : "verweisen"} darauf — wer nur den alten Ort lesen darf, kann es danach nicht mehr öffnen.`,
      });
  }
  return { target, entries };
}

async function countReadableAt(
  readable: { OR: Array<Record<string, unknown>> },
  scope: { projectId: string; topicId?: string | null },
  refs: Array<{ targetType: string; targetId: string }>,
): Promise<number> {
  if (refs.length === 0) return 0;
  const ids = (t: string) => refs.filter((r) => r.targetType === t).map((r) => r.targetId);
  const where = (list: string[]) => ({ AND: [readable, scope, { id: { in: list } }] });
  const [notes, files, bookmarks, diagrams] = await Promise.all([
    ids("NOTE").length ? prisma.note.count({ where: where(ids("NOTE")) }) : 0,
    ids("FILE").length ? prisma.fileEntry.count({ where: where(ids("FILE")) }) : 0,
    ids("BOOKMARK").length ? prisma.bookmark.count({ where: where(ids("BOOKMARK")) }) : 0,
    ids("DIAGRAM").length ? prisma.diagram.count({ where: where(ids("DIAGRAM")) }) : 0,
  ]);
  return notes + files + bookmarks + diagrams;
}

/**
 * Anhänge einer Notiz: Dateien, auf die sie verweist und die an ihrem Ort im
 * Ordner „Notizen-Anhänge“ liegen. `shared` = auch von einer Notiz genutzt,
 * die nicht in `movingNotes` steht. Unabhängig vom Ziel.
 */
async function attachmentsOf(noteId: string, from: Place, movingNotes: readonly string[] = [], skip: (fileId: string) => boolean = () => false): Promise<Array<MoveManyAttachment & { shared: boolean }>> {
  const refs = await prisma.noteReference.findMany({ where: { noteId, targetType: "FILE" }, select: { targetId: true } });
  if (refs.length === 0) return [];
  const files = await prisma.fileEntry.findMany({
    where: { id: { in: refs.map((r) => r.targetId) }, projectId: from.projectId, topicId: from.topicId, folder: NOTE_ATTACHMENT_FOLDER },
    select: { id: true, name: true },
    orderBy: { name: "asc" },
  });
  const left = files.filter((f) => !skip(f.id));
  if (left.length === 0) return [];
  const shared = await usedByOtherNotes(left.map((f) => f.id), [noteId, ...movingNotes]);
  return left.map((f) => ({ ...f, shared: shared.has(f.id) }));
}

/**
 * Welche dieser Dateien Notizen außer `notes` nutzen. Je EINE Abfrage für
 * alle Dateien: Die Notizseite ruft das bei jedem Aufbau (ownAttachmentIds).
 */
async function usedByOtherNotes(fileIds: string[], notes: string[]): Promise<Set<string>> {
  const where = { targetType: "FILE" as const, targetId: { in: fileIds } };
  const others = { notIn: notes };
  const [references, remarks] = await Promise.all([
    prisma.noteReference.groupBy({ by: ["targetId"], where: { ...where, noteId: others } }),
    // Auch Anmerkungen zu Aufgaben anderer Notizen können den Anhang verlinken.
    prisma.taskRemarkReference.groupBy({ by: ["targetId"], where: { ...where, remark: { noteId: others } } }),
  ]);
  return new Set([...references, ...remarks].map((r) => r.targetId));
}

/**
 * Eigene Anhänge, die beim Einzel-Verschieben mitwandern (moveNoteWithAttachments),
 * soweit am Ziel nichts dagegen spricht — für den Hinweis unter „Mehr“, bevor
 * das Ziel feststeht. Der Aufrufer hat das Recht an der Notiz geprüft.
 */
export async function ownAttachmentIds(note: Place & { id: string }): Promise<string[]> {
  return (await attachmentsOf(note.id, { projectId: note.projectId, topicId: note.topicId })).filter((a) => !a.shared).map((a) => a.id);
}

const STAYS_HINT = "Wer nur den neuen Ort lesen darf, sieht ihn in der Notiz nicht.";

/**
 * Welche Anhänge einer Notiz mitwandern. Mitgenommen wird nur, was keine
 * andere (nicht mitwandernde) Notiz nutzt und am Ziel verschoben werden
 * kann — geprüft über planFileMove (Rechte, gleicher Name am Ziel).
 */
async function assessAttachments(
  actor: Actor,
  noteId: string,
  from: Place,
  to: Place,
  take: boolean,
  moving: Set<string>,
  claimed: Set<string>,
): Promise<NonNullable<MoveManyEntry["attachments"]>> {
  const out: NonNullable<MoveManyEntry["attachments"]> = { moving: [], staying: [] };
  const movingNotes = [...moving].filter((k) => k.startsWith("note:")).map((k) => k.slice(5));
  // Selbst ausgewählt oder schon bei einer anderen Notiz dieses Vorgangs: dort erledigt.
  const done = (fileId: string) => moving.has(`file:${fileId}`) || claimed.has(fileId);
  for (const { shared, ...f } of await attachmentsOf(noteId, from, movingNotes, done)) {
    if (shared) {
      out.staying.push({ ...f, why: "shared", reason: `Anhang „${f.name}“ wird auch in anderen Notizen verwendet und bleibt am alten Ort. ${STAYS_HINT}` });
      continue;
    }
    if (!take) {
      out.staying.push({ ...f, why: "off", reason: `Anhang „${f.name}“ bleibt am alten Ort (Anhänge mitnehmen ist aus). ${STAYS_HINT}` });
      continue;
    }
    try {
      const p = await planFileMove(actor, f.id, { projectId: to.projectId, topicId: to.topicId });
      if (p.to && !samePlace(p.to, from)) {
        out.moving.push(f);
        claimed.add(f.id);
      }
    } catch (err) {
      out.staying.push({ ...f, why: "blocked", reason: `Anhang „${f.name}“ bleibt am alten Ort: ${rejectionOf(err).reason} ${STAYS_HINT}` });
    }
  }
  return out;
}

function countsOf(entries: MoveManyEntry[]): MoveManyReport["counts"] {
  return {
    move: entries.filter((e) => e.status === "move" || e.status === "moved").length,
    here: entries.filter((e) => e.status === "here").length,
    rejected: entries.filter((e) => e.status === "rejected").length,
    attachments: entries.reduce((n, e) => n + (e.attachments?.moved?.length ?? e.attachments?.moving.length ?? 0), 0),
  };
}

/** Anhänge einer schon verschobenen Notiz nachziehen; was nicht geht, bleibt mit Grund am alten Ort. */
async function moveAttachments(actor: Actor, noteId: string, list: readonly MoveManyAttachment[], to: Place, bulkId: string) {
  const moved: MoveManyAttachment[] = [];
  const failed: Array<MoveManyAttachment & { reason: string }> = [];
  for (const a of list) {
    try {
      await moveFile(actor, a.id, to, { bulk: { id: bulkId, attachmentOf: noteId } });
      moved.push(a);
    } catch (err) {
      if (!(err instanceof AppError)) console.error("[move-many]", err);
      failed.push({ ...a, reason: rejectionOf(err).reason });
    }
  }
  return { moved, failed };
}

/**
 * Eine Notiz samt ihren eigenen Anhängen verschieben („Mehr“ → Verschieben,
 * MCP `move_item`):
 * dieselbe Auswahl und dieselben Prüfungen am Ziel wie beim Sammel-Verschieben.
 * Fehler der Notiz selbst wirft es wie `moveNote`; ein Anhang, der nicht
 * mitkann, hält sie nicht auf: `failed` = eigener Anhang, der am alten Ort
 * blieb (gleicher Name am Ziel, Fehler beim Verschieben), `shared` = blieb,
 * weil andere Notizen ihn nutzen. `reason` ist je ein ganzer Satz.
 */
export async function moveNoteWithAttachments(
  actor: Actor,
  noteId: string,
  target: MoveTarget,
  opts: Pick<MoveOptions, "baseVersion"> = {},
): Promise<{ moved: MoveManyAttachment[]; failed: Array<MoveManyAttachment & { reason: string }>; shared: Array<MoveManyAttachment & { reason: string }> }> {
  const { from, to } = await planNoteMove(actor, noteId, target);
  if (!to) return { moved: [], failed: [], shared: [] };
  // Vor dem Verschieben bestimmen: Danach liegt die Notiz nicht mehr bei ihren Anhängen.
  const { moving, staying } = await assessAttachments(actor, noteId, from, to, true, new Set([`note:${noteId}`]), new Set());
  const bulkId = randomUUID();
  await moveNote(actor, noteId, target, moving.length > 0 ? { ...opts, bulk: { id: bulkId } } : opts);
  const { moved, failed } = await moveAttachments(actor, noteId, moving, to, bulkId);
  const late = failed.map((f) => ({ ...f, reason: `Anhang „${f.name}“ blieb am alten Ort: ${f.reason}` }));
  return { moved, failed: [...staying.filter((s) => s.why !== "shared"), ...late], shared: staying.filter((s) => s.why === "shared") };
}

/**
 * Hinweis nach dem Einzel-Verschieben: Welche der genannten Anhänge
 * (`?geblieben=`, `leftAttachmentsQuery`) liegen wirklich noch woanders als
 * die Notiz, und warum? Beides aus dem jetzigen Stand, nichts aus der
 * Adresse — nach einem Neuladen stimmt es weiter, und was inzwischen
 * nachgezogen ist, fehlt. Nur Lesbares, auf das die Notiz verweist.
 */
export async function leftAttachments(actor: Actor, note: Place & { id: string }, ids: readonly string[]): Promise<Array<MoveManyAttachment & { href: string; why: LeftAttachmentReason }>> {
  if (ids.length === 0) return [];
  const refs = await prisma.noteReference.findMany({ where: { noteId: note.id, targetType: "FILE", targetId: { in: [...ids] } }, select: { targetId: true } });
  if (refs.length === 0) return [];
  const here = { projectId: note.projectId, topicId: note.topicId };
  const readable = await prisma.fileEntry.findMany({
    where: { AND: [await readableWhere(actor), { id: { in: refs.map((r) => r.targetId) } }] },
    select: { id: true, name: true, folder: true, projectId: true, topicId: true, project: { select: { slug: true } }, topic: { select: { slug: true } } },
    orderBy: { name: "asc" },
  });
  // Nicht in SQL: `NOT (topicId = …)` ließe Dateien direkt am Projekt (NULL) weg.
  const files = readable.filter((f) => !samePlace(f, here));
  if (files.length === 0) return [];
  const [shared, taken] = await Promise.all([
    usedByOtherNotes(files.map((f) => f.id), [note.id]),
    prisma.fileEntry.findMany({ where: { ...here, OR: files.map((f) => ({ folder: f.folder, name: f.name })) }, select: { folder: true, name: true } }),
  ]);
  return files.map((f) => ({
    id: f.id,
    name: f.name,
    href: fileHref({ projectSlug: f.project.slug, topicSlug: f.topic?.slug }, f.id),
    why: shared.has(f.id) ? "shared" : taken.some((t) => t.folder === f.folder && t.name === f.name) ? "name" : "error",
  }));
}

/** Vorschau: was ginge, was nicht und warum, besondere Folgen — ändert nichts. */
export async function previewMoveMany(actor: Actor, raw: MoveManyInput): Promise<MoveManyReport> {
  const input = moveManyInput.parse(raw);
  const { target, entries } = await assessAll(actor, input);
  return { preview: true, bulkId: null, target, entries, counts: countsOf(entries) };
}

/**
 * Verschiebt alle Einträge, die die Prüfung bestehen, je über den
 * vorhandenen Einzel-Dienst (der erneut prüft — Änderungen seit der
 * Prüfung führen zu einer Ablehnung dieses Eintrags, nicht zum Abbruch).
 */
export async function moveMany(actor: Actor, raw: MoveManyInput): Promise<MoveManyReport> {
  const input = moveManyInput.parse(raw);
  const { target, entries } = await assessAll(actor, input);
  const to: Place = { projectId: target.projectId, topicId: target.topicId };
  const bulkId = randomUUID();
  for (const entry of entries) {
    if (entry.status !== "move") continue;
    const opts = { bulk: { id: bulkId } };
    try {
      switch (entry.type) {
        case "note":
          await moveNote(actor, entry.id, to, opts);
          break;
        case "file":
          await moveFile(actor, entry.id, to, opts);
          break;
        case "link":
          await moveBookmark(actor, entry.id, to, opts);
          break;
        case "diagram":
          await moveDiagram(actor, entry.id, to, opts);
          break;
      }
      entry.status = "moved";
    } catch (err) {
      if (!(err instanceof AppError) && !(err instanceof z.ZodError)) console.error("[move-many]", err);
      // Nicht verschoben: keine Folgen, auch die Anhänge bleiben.
      Object.assign(entry, { status: "rejected", ...rejectionOf(err), effects: [] });
      delete entry.attachments;
      continue;
    }
    if (entry.attachments && entry.attachments.moving.length > 0) {
      Object.assign(entry.attachments, await moveAttachments(actor, entry.id, entry.attachments.moving, to, bulkId));
      for (const a of entry.attachments.failed ?? []) entry.effects.push({ kind: "attachment-failed", text: `Anhang „${a.name}“ blieb am alten Ort: ${a.reason}` });
    }
  }
  return { preview: false, bulkId, target, entries, counts: countsOf(entries) };
}
