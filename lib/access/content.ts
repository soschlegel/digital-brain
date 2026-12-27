/**
 * Rechte an Inhalten eines Ortes: Notiz, Link, Datei, Grafik, Repo, Suche —
 * dazu Ziele des Verschiebens.
 */
import type { MemberRole } from "@/lib/generated/prisma/client";
import { AccessDeniedError, ArchivedEntryError, ArchivedProjectError, NotFoundError } from "@/lib/errors";

import { atLeast, canArchiveEntry, entryArchiveBlocks, placeArchived, roleRank } from "./rules";
import type { Actor } from "./types";
import { archivedPlaceError, loadReadable, type ContentTarget } from "./context";
import { listVisibleProjects } from "./views";

/**
 * Prüft das Recht an einem Inhalt (Notiz, Datei, Grafik, Repo, Suche) mit
 * optionalem Topic. Unsichtbar → NotFoundError, sichtbar aber zu wenig Recht
 * → AccessDeniedError. Liefert die wirksame Rolle.
 *
 * Archiviertes Projekt (Regel 7): Wer mehr als Lesen verlangt — oder mit
 * `changes` etwas am Ort ändert, wofür sonst Leserecht genügt (Termin in den
 * eigenen Kalender eintragen merkt das an der Notiz) —, bekommt
 * ArchivedProjectError mit eindeutiger Meldung. Nur wer den Ort sieht,
 * erfährt so, dass er archiviert ist.
 */
export async function requireContentRole(actor: Actor, target: ContentTarget, min: MemberRole, opts: { changes?: boolean } = {}): Promise<MemberRole> {
  const { ctx, role } = await loadReadable(actor, target);
  if (placeArchived(ctx, target.topicId) && (opts.changes || roleRank(min) > roleRank("VIEWER"))) throw archivedPlaceError(ctx);
  if (!atLeast(role, min)) throw new AccessDeniedError();
  return role;
}

/** Ein einzeln archivierbarer Eintrag (Notiz, Link): Ort und eigenes Archiv — `archivedAt` ist Pflicht, damit kein Aufrufer es vergisst. */
export type EntryTarget = ContentTarget & { archivedAt: Date | null };

/**
 * Wie `requireContentRole`, dazu Regel 7b: Ist der Eintrag selbst
 * archiviert, wirft jede Anforderung über VIEWER (bzw. mit `changes`)
 * ArchivedEntryError. Reihenfolge: zuerst der Ort (unsichtbar → 404,
 * archivierter Ort → dessen Fehler, zu wenig Recht → 403), dann der Eintrag.
 */
export async function requireEntryRole(actor: Actor, entry: EntryTarget, min: MemberRole, opts: { changes?: boolean } = {}): Promise<MemberRole> {
  const role = await requireContentRole(actor, entry, min, opts);
  if (entryArchiveBlocks({ archived: entry.archivedAt !== null }, min, opts)) throw new ArchivedEntryError();
  return role;
}

/**
 * Notiz bzw. Link archivieren oder wiederherstellen (Regel 7b,
 * `canArchiveEntry`). Unsichtbar → 404; archivierter Ort → dessen Fehler
 * (Vorrang des übergeordneten Archivs); zu wenig Recht → 403.
 */
export async function requireEntryArchiver(actor: Actor, entry: ContentTarget): Promise<MemberRole> {
  const { ctx, role } = await loadReadable(actor, entry);
  if (canArchiveEntry(actor, ctx, entry.topicId)) return role;
  if (placeArchived(ctx, entry.topicId)) throw archivedPlaceError(ctx);
  throw new AccessDeniedError("Archivieren darf, wer hier bearbeiten darf.");
}

/**
 * Ziel eines Verschiebens in ein ANDERES Projekt: verlangt dort dasselbe
 * Recht wie Anlegen (EDITOR, beim API-Key also WRITE-Scope). Jeder
 * Fehlschlag — unbekannt, unsichtbar, nur lesbar, Topic gehört nicht zum
 * Projekt — meldet einheitlich „nicht gefunden“: Ziele ohne Schreibrecht
 * sind nicht wählbar, und eine Id soll nicht verraten, ob es den Ort gibt.
 */
export async function requireMoveTarget(actor: Actor, target: { projectId: string; topicId: string | null }): Promise<MemberRole> {
  try {
    return await requireContentRole(actor, target, "EDITOR");
  } catch (err) {
    // Archiviertes, aber sichtbares Ziel: eindeutige Meldung statt „nicht gefunden“ (verrät nichts Unsichtbares).
    if (err instanceof ArchivedProjectError) throw err;
    if (err instanceof NotFoundError || err instanceof AccessDeniedError) throw new NotFoundError("Ziel nicht gefunden.");
    throw err;
  }
}

/** Ein Ort, an dem der Akteur schreiben darf (Projekt direkt bzw. Topic). */
export type WritablePlace = { topicId: string | null; topicName: string | null; topicSlug: string | null };

export type WritableProject = {
  id: string;
  name: string;
  slug: string;
  isPrivate: boolean;
  places: WritablePlace[];
};

/**
 * Alle Orte mit mindestens EDITOR — Auswahl „Verschieben“ über
 * Projektgrenzen. Gleiche Regeln wie überall (private Projekte, Scopes eines
 * API-Keys); Projekte ohne beschreibbaren Ort fehlen ganz.
 */
export async function listWritablePlaces(actor: Actor): Promise<WritableProject[]> {
  const out: WritableProject[] = [];
  for (const v of await listVisibleProjects(actor)) {
    const places: WritablePlace[] = [];
    if (atLeast(v.role, "EDITOR")) places.push({ topicId: null, topicName: null, topicSlug: null });
    for (const t of v.topics) {
      if (atLeast(v.topicRoles.get(t.id) ?? "NONE", "EDITOR")) places.push({ topicId: t.id, topicName: t.name, topicSlug: t.slug });
    }
    if (places.length > 0) out.push({ id: v.project.id, name: v.project.name, slug: v.project.slug, isPrivate: v.project.isPrivate, places });
  }
  return out;
}
