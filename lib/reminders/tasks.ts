/**
 * Aufgaben aus Sicht der Erinnerungen: welche gehen eine Person an?
 *
 * Gelesen wird über `listTasks` (lib/tasks) — also nur, was die Person JETZT
 * lesen darf (`readableWhere` aus lib/access). Wer an einem Ort mitarbeitet
 * (für nicht zugewiesene Aufgaben), entscheidet `memberContentRole` aus
 * lib/access.
 */
import { atLeast, listVisibleProjects, memberContentRole, type Actor } from "@/lib/access";
import { addDays, formatIsoDate, zonedDate, DEFAULT_TIME_ZONE } from "@/lib/dates/zone";
import { quietProjectIds } from "@/lib/navigation/hidden";
import { prisma } from "@/lib/prisma";
import { listTasks, type TaskItem } from "@/lib/tasks/service";

import type { PlanTask } from "./plan";

export function placeKeyOf(t: { projectId: string; topicId: string | null }): string {
  return t.topicId ? `t:${t.topicId}` : `p:${t.projectId}`;
}

/** Orte, an denen die Person als Mitglied oder Eigentümer mindestens bearbeiten darf. */
export async function editorPlaceKeys(actor: Actor): Promise<Set<string>> {
  const out = new Set<string>();
  for (const v of await listVisibleProjects(actor)) {
    if (atLeast(memberContentRole(actor, v.ctx, null), "EDITOR")) out.add(`p:${v.project.id}`);
    for (const t of v.topics) if (atLeast(memberContentRole(actor, v.ctx, t.id), "EDITOR")) out.add(`t:${t.id}`);
  }
  return out;
}

export type ReminderTask = TaskItem & PlanTask;

/**
 * Offene Aufgaben mit Fälligkeit bis einschließlich morgen (Vorlauf über
 * Mitternacht), die die Person lesen darf — mit allem, was die Planung braucht.
 */
export async function loadReminderTasks(actor: Actor, now: Date, timeZone = DEFAULT_TIME_ZONE): Promise<ReminderTask[]> {
  const until = formatIsoDate(addDays(zonedDate(now, timeZone), 1));
  // Keine Erinnerungen aus ausgeblendeten (Wunsch der Person) und archivierten Projekten (dort ruht alles).
  const quiet = [...(await quietProjectIds(actor.userId))];
  const items = (await listTasks(actor, { status: "open", dueBefore: until, limit: 1000, excludeProjectIds: quiet })).filter((t) => t.dueDate);
  if (items.length === 0) return [];
  const [extra, editor] = await Promise.all([
    prisma.task.findMany({ where: { id: { in: items.map((t) => t.id) } }, select: { id: true, createdAt: true, dueRef: true, assigneeIds: true } }),
    editorPlaceKeys(actor),
  ]);
  const byId = new Map(extra.map((e) => [e.id, e]));
  return items.flatMap((t) => {
    const e = byId.get(t.id);
    if (!e || !t.dueDate) return [];
    const placeKey = placeKeyOf(t);
    return [
      {
        ...t,
        dueDate: t.dueDate,
        mine: e.assigneeIds.includes(actor.userId),
        // „@Jemand“, der sich keinem Mitglied zuordnen ließ, ist trotzdem nicht „niemandem zugewiesen“.
        unassigned: e.assigneeIds.length === 0 && t.mentions.length === 0,
        editorHere: editor.has(placeKey),
        placeKey,
        placeLabel: `${t.projectName}${t.topicName ? ` › ${t.topicName}` : ""}`,
        createdAt: e.createdAt,
        dueRef: e.dueRef,
      },
    ];
  });
}
