/**
 * Zähler der Abschnittsleiste eines Projekts bzw. Topics: Notizen am Ort und
 * offene Aufgaben (wie die Reiter sie zeigen). Zwei `COUNT`-Abfragen über
 * vorhandene Indizes; Rechte aus der bereits geladenen Sicht (lib/access).
 */
import type { Prisma } from "@/lib/generated/prisma/client";

import { atLeast, readableWhereOfViews, type ProjectView } from "@/lib/access";
import { prisma } from "@/lib/prisma";
import { NOT_ARCHIVED_NOTE, NOT_CHECKLIST } from "@/lib/tasks/service";

import { ACTIVE_TOPIC_WHERE } from "./archive-filter";

export type PlaceCounts = { notes: number; openTasks: number };

/**
 * `topicId` null = Projektseite: Notizen direkt am Projekt (wie der Reiter
 * „Notizen“), offene Aufgaben im ganzen Projekt, soweit lesbar (wie der
 * Reiter „Aufgaben“). Mit Topic: beides im Topic. Ohne Leserecht am Ort
 * (Projektrolle „nur einzelne Topics“) gibt es keine Inhaltsreiter → null.
 */
export async function placeCounts(view: ProjectView, topicId: string | null): Promise<PlaceCounts | null> {
  const role = topicId ? (view.topicRoles.get(topicId) ?? "NONE") : view.role;
  if (!atLeast(role, "VIEWER")) return null;
  const projectId = view.project.id;
  // Archivierte Notizen (Regel 7b) zählen nicht; am Projekt auch keine Aufgaben archivierter Topics (7a, wie der Reiter).
  const noteWhere: Prisma.NoteWhereInput = topicId
    ? { projectId, topicId, ...NOT_ARCHIVED_NOTE }
    : { AND: [readableWhereOfViews([view]) as Prisma.NoteWhereInput, { projectId }, NOT_ARCHIVED_NOTE, ACTIVE_TOPIC_WHERE as Prisma.NoteWhereInput] };
  const [notes, openTasks] = await Promise.all([
    prisma.note.count({ where: { projectId, topicId, ...NOT_ARCHIVED_NOTE } }),
    // Wie der Reiter: Kästchen aus Checklisten zählen nicht als offene Aufgaben.
    prisma.task.count({ where: { done: false, note: { AND: [noteWhere, NOT_CHECKLIST] } } }),
  ]);
  return { notes, openTasks };
}
