/**
 * Gemeinsames für das Verschieben von Inhalten (Notiz, Datei, Link, Grafik,
 * Repo) — innerhalb eines Projekts und über Projektgrenzen. Die
 * eigentlichen Verschiebe-Funktionen bleiben in den Diensten der Bereiche
 * (moveNote, moveFile, moveBookmark, moveDiagram, moveRepo); Oberfläche und
 * MCP (`move_item`) rufen dieselben. Beschreibung:
 * docs/komponenten/projekte-topics.md, Abschnitt „Verschieben“.
 *
 * Regeln über Projektgrenzen:
 * - Recht: EDITOR am Ursprung (wie Löschen) UND am Ziel (wie Anlegen),
 *   beides über lib/access. Ziel ohne Schreibrecht = „nicht gefunden“.
 * - Atomar: Inhalt, Suchindex-Abschnitte, Audit und Ereignisse in EINER
 *   Transaktion; der Inhalt wird darin gesperrt und sein Ort erneut
 *   verglichen (gleichzeitiges Verschieben/Löschen → Konflikt statt halber
 *   Zustand).
 * - Alles andere hängt nur an der Id des Inhalts (Versionen, Aufgaben,
 *   Verweise, Termine, Kurzfassungen, Indexstatus, Dateiablage nach Hash,
 *   Bare-Repo nach Repo-Id) und wandert damit von selbst mit.
 */
import { z } from "zod";

import { readableWhere, requireMoveTarget, type Actor } from "@/lib/access";
import { ConflictError, ValidationError } from "@/lib/errors";
import { prisma, type Db } from "@/lib/prisma";

export type Place = { projectId: string; topicId: string | null };

/**
 * Ziel eines Verschiebens. `projectId` fehlt oder gleich dem Ursprung =
 * innerhalb des Projekts (bisheriges Verhalten des jeweiligen Dienstes).
 */
export type MoveTarget = { projectId?: string | null; topicId: string | null };

const id = z.string().min(1).max(100);

export const moveTargetInput = z.object({
  projectId: id.nullish(),
  topicId: id.nullable(),
});

/** Wechselt der Inhalt das Projekt? */
export function crossesProject(from: Place, target: MoveTarget): boolean {
  return Boolean(target.projectId) && target.projectId !== from.projectId;
}

/**
 * Ziel in ein anderes Projekt prüfen (Recht über lib/access, Eingabe mit
 * zod). Liefert den normalisierten Ort.
 */
export async function resolveCrossProjectTarget(actor: Actor, raw: MoveTarget): Promise<Place> {
  const t = moveTargetInput.parse(raw);
  if (!t.projectId) throw new ValidationError("Zielprojekt fehlt.");
  const place = { projectId: t.projectId, topicId: t.topicId ?? null };
  await requireMoveTarget(actor, place);
  return place;
}

/** Tabellen der verschiebbaren Inhalte — feste Liste, nie aus Eingaben. */
const TABLES = { note: "Note", file: "FileEntry", bookmark: "Bookmark", diagram: "Diagram", repo: "Repo" } as const;
export type MovableKind = keyof typeof TABLES;

/**
 * In der Transaktion: Zeile sperren und prüfen, dass der Inhalt noch dort
 * liegt, wo die Rechte geprüft wurden (und optional noch die erwartete
 * Version hat). Sonst Konflikt — nichts wird geändert.
 */
export async function lockAtPlace(
  tx: Db,
  kind: MovableKind,
  contentId: string,
  expected: Place,
  opts: Pick<MoveOptions, "baseVersion"> = {},
): Promise<void> {
  const rows = await tx.$queryRawUnsafe<Array<{ projectId: string; topicId: string | null; version: number | null }>>(
    kind === "repo"
      ? `SELECT "projectId", "topicId", NULL::int AS "version" FROM "${TABLES[kind]}" WHERE "id" = $1 FOR UPDATE`
      : `SELECT "projectId", "topicId", "version" FROM "${TABLES[kind]}" WHERE "id" = $1 FOR UPDATE`,
    contentId,
  );
  const row = rows[0];
  if (!row || row.projectId !== expected.projectId || (row.topicId ?? null) !== (expected.topicId ?? null)) {
    throw new ConflictError("Der Inhalt wurde inzwischen verschoben oder gelöscht. Bitte neu laden.");
  }
  if (opts.baseVersion !== undefined && row.version !== null && row.version !== opts.baseVersion) {
    throw new ConflictError(`Der Inhalt wurde inzwischen geändert (jetzt Version ${row.version}). Bitte neu laden.`);
  }
}

/**
 * Ergebnis der Prüfungen vor dem Verschieben (planNoteMove, planFileMove,
 * planBookmarkMove, planDiagramMove): `to` null = liegt schon dort. Dieselben
 * Funktionen prüfen beim echten Verschieben und in der Vorschau des
 * Sammel-Verschiebens (lib/content/move-many.ts) — eine Rechte-Logik.
 */
export type MovePlan<T> = { item: T; from: Place; to: Place | null };

/** Optionen der Verschiebe-Dienste. */
export type MoveOptions = {
  baseVersion?: number;
  /**
   * Teil eines Sammel-Verschiebens: Kennung des Vorgangs (gleich für alle
   * Einträge) und — bei mitgenommenen Anhängen — die Notiz, zu der sie
   * gehören. Steht im AuditLog.
   */
  bulk?: { id: string; attachmentOf?: string };
};

/** Audit-Zusatz eines Sammel-Verschiebens (leer beim Einzel-Verschieben). */
export function bulkDetails(opts: MoveOptions): Record<string, string | boolean | null> {
  if (!opts.bulk) return {};
  return { bulk: true, bulkId: opts.bulk.id, ...(opts.bulk.attachmentOf ? { attachmentOf: opts.bulk.attachmentOf } : {}) };
}

/** Audit-Details eines Verschiebens: immer von/nach, Projekte nur beim Wechsel. */
export function moveDetails(from: Place, to: Place, extra: Record<string, string | boolean | null> = {}): Record<string, string | boolean | null> {
  const cross = from.projectId !== to.projectId;
  return {
    ...(cross ? { fromProjectId: from.projectId, toProjectId: to.projectId, crossProject: true } : {}),
    fromTopicId: from.topicId,
    toTopicId: to.topicId,
    ...extra,
  };
}

/**
 * Verweise einer Notiz (auch eingebettete Bilder/Dateien) auf Inhalte in
 * `projectId`, die der Akteur lesen darf — für den Hinweis „… verweist auf
 * N Inhalte in ‚Altprojekt‘ – die bleiben dort“. Unlesbares zählt nicht mit
 * (keine Auskunft über Unsichtbares). `exclude`: Ids mitwandernder Anhänge.
 */
export async function countNoteReferencesInto(actor: Actor, noteId: string, projectId: string, exclude: readonly string[] = []): Promise<number> {
  const refs = await prisma.noteReference.findMany({ where: { noteId: id.parse(noteId), targetId: { notIn: [...exclude] } }, select: { targetType: true, targetId: true } });
  if (refs.length === 0) return 0;
  const readable = await readableWhere(actor, { projectId });
  const ids = (t: string) => refs.filter((r) => r.targetType === t).map((r) => r.targetId);
  const where = (list: string[]) => ({ AND: [readable, { projectId, id: { in: list } }] });
  const [notes, files, bookmarks, diagrams] = await Promise.all([
    ids("NOTE").length ? prisma.note.count({ where: where(ids("NOTE")) }) : 0,
    ids("FILE").length ? prisma.fileEntry.count({ where: where(ids("FILE")) }) : 0,
    ids("BOOKMARK").length ? prisma.bookmark.count({ where: where(ids("BOOKMARK")) }) : 0,
    ids("DIAGRAM").length ? prisma.diagram.count({ where: where(ids("DIAGRAM")) }) : 0,
  ]);
  return notes + files + bookmarks + diagrams;
}

/** Formularwert der Zielauswahl `<projektId>|<topicId>` (leer = direkt am Projekt). */
export function parseMoveTargetField(value: string): { projectId: string; topicId: string | null } {
  const [projectId, topicId = ""] = value.split("|");
  if (!projectId) throw new ValidationError("Bitte ein Ziel wählen.");
  return moveTargetInput.extend({ projectId: id }).parse({ projectId, topicId: topicId || null }) as { projectId: string; topicId: string | null };
}
