/**
 * Terminvorschläge an Dateien und Links (Erstauswertung, lib/insights):
 * Merker wie bei Notizen (CalendarEntry), aber in `SourceCalendarEntry`.
 * Eintragen in den EIGENEN Kalender braucht Leserecht an der Quelle; „Kein
 * Termin“ blendet den Vorschlag für alle aus und braucht EDITOR. Beides im
 * AuditLog. Eingetragen wird nie hier — nur nach Bestätigung im Dialog.
 *
 * „Gegenstand“ eines Vorschlags im Dialog (`subject`): bei Notizen deren Id
 * (unverändert), bei Dateien und Links `file:<id>` bzw. `bookmark:<id>` —
 * Ids enthalten nie einen Doppelpunkt, die Formen sind eindeutig.
 */
import type { CalendarWay } from "@/lib/generated/prisma/client";
import { z } from "zod";

import { requireEntryRole, type Actor } from "@/lib/access";
import { audit } from "@/lib/audit";
import { NotFoundError } from "@/lib/errors";
import { prisma } from "@/lib/prisma";
import { getSource } from "@/lib/rag/sources";
import { publicBaseUrl } from "@/mcp/context";

import { calendarEventSchema, type CalendarEventInput } from "./event";
import { SUGGESTION_KEY_RE } from "./suggest";

export type CalendarSourceType = "FILE" | "BOOKMARK";
export type CalendarSubject = { kind: "NOTE"; id: string } | { kind: CalendarSourceType; id: string };

const idSchema = z.string().min(1).max(100).regex(/^[^:\s]+$/);

/** `subject` aus dem Dialog lesen (zod an der Grenze). */
export function parseSubject(raw: string): CalendarSubject {
  const m = /^(file|bookmark):(.+)$/.exec(raw);
  if (m) return { kind: m[1] === "file" ? "FILE" : "BOOKMARK", id: idSchema.parse(m[2]) };
  return { kind: "NOTE", id: idSchema.parse(raw) };
}

export function subjectOf(sourceType: CalendarSourceType, id: string): string {
  return `${sourceType === "FILE" ? "file" : "bookmark"}:${id}`;
}

const keySchema = z.string().regex(SUGGESTION_KEY_RE, "Ungültiger Vorschlag.");

async function placeOf(sourceType: CalendarSourceType, sourceId: string) {
  const scope = await getSource(sourceType).scope(sourceId);
  if (!scope) throw new NotFoundError(sourceType === "FILE" ? "Datei nicht gefunden." : "Link nicht gefunden.");
  // Links tragen ihr eigenes Archiv (Regel 7b), Dateien nicht.
  return { projectId: scope.projectId, topicId: scope.topicId, archivedAt: scope.archivedAt ?? null };
}

/** Öffentliche Adresse der Quelle in der App (Beschreibung und Rücksprung im Termin). */
export async function sourceAbsoluteUrl(sourceType: CalendarSourceType, sourceId: string): Promise<string> {
  const d = (await getSource(sourceType).describe([sourceId])).get(sourceId);
  return d ? `${publicBaseUrl() ?? ""}${d.href}` : "";
}

/** Ort prüfen (Leserecht bzw. EDITOR für „Kein Termin“); archivierte Projekte nehmen nichts an. */
export async function requireSourceCalendarRight(actor: Actor, sourceType: CalendarSourceType, sourceId: string, way: CalendarWay) {
  const place = await placeOf(sourceType, sourceId);
  await requireEntryRole(actor, place, way === "DISMISSED" ? "EDITOR" : "VIEWER", { changes: true });
  return place;
}

export async function recordSourceCalendarEntry(
  actor: Actor,
  raw: { sourceType: CalendarSourceType; sourceId: string; key: string; way: CalendarWay; event?: CalendarEventInput; eventUrl?: string | null; externalId?: string | null; calendarId?: string | null },
): Promise<void> {
  const sourceId = idSchema.parse(raw.sourceId);
  const key = keySchema.parse(raw.key);
  const way = z.enum(["LINK", "ICS", "GOOGLE", "DISMISSED"]).parse(raw.way);
  const sourceType = z.enum(["FILE", "BOOKMARK"]).parse(raw.sourceType);
  const place = await requireSourceCalendarRight(actor, sourceType, sourceId, way);
  const ev = way === "DISMISSED" || !raw.event ? null : calendarEventSchema.parse(raw.event);
  const data = {
    way,
    userId: actor.userId,
    title: ev?.title ?? "",
    date: ev?.date ?? null,
    startTime: ev && !ev.allDay ? (ev.startTime ?? null) : null,
    allDay: ev?.allDay ?? true,
    eventUrl: raw.eventUrl ?? null,
    externalId: raw.externalId ?? null,
    calendarId: raw.calendarId ?? null,
    createdAt: new Date(),
  };
  await prisma.$transaction(async (tx) => {
    await tx.sourceCalendarEntry.upsert({ where: { sourceType_sourceId_key: { sourceType, sourceId, key } }, create: { sourceType, sourceId, key, ...data }, update: data });
    await audit(
      {
        actor,
        action: way === "DISMISSED" ? "calendar.dismiss" : "calendar.entry",
        entityType: sourceType === "FILE" ? "FileEntry" : "Bookmark",
        entityId: sourceId,
        projectId: place.projectId,
        topicId: place.topicId,
        details: { key, way, date: data.date },
      },
      tx,
    );
  });
}

/** „Kein Termin“ zurücknehmen (EDITOR). */
export async function clearSourceCalendarEntry(actor: Actor, sourceType: CalendarSourceType, sourceId: string, key: string): Promise<void> {
  const id = idSchema.parse(sourceId);
  const k = keySchema.parse(key);
  const place = await placeOf(sourceType, id);
  await requireEntryRole(actor, place, "EDITOR");
  await prisma.sourceCalendarEntry.deleteMany({ where: { sourceType, sourceId: id, key: k } });
}
