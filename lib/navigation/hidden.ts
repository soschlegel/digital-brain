/**
 * Projekte je Person ausblenden (docs/komponenten/oberflaeche.md#ausblenden).
 *
 * Rein persönlich: Für alle anderen ändert sich nichts, Rechte und Inhalte
 * bleiben unberührt. Ausgeblendete Projekte fehlen in Seitenleiste,
 * Projektliste (eigener Bereich), „Zuletzt geändert“, „Heute“, „Neues“ und
 * Erinnerungen; erreichbar bleiben sie über die Adresse, die Suche und den
 * Schnellwechsler. Ausblenden löst eine Anheftung (beides zugleich ergibt
 * keinen Sinn).
 */
import { cache } from "react";

import { requireProjectView, type Actor } from "@/lib/access";
import { prisma } from "@/lib/prisma";

/** Ausblenden bzw. wieder einblenden — nur sichtbare Projekte (sonst „nicht gefunden“), kein Audit. */
export async function setProjectHidden(actor: Actor, projectId: string, hidden: boolean): Promise<void> {
  await requireProjectView(actor, projectId);
  const key = { userId_projectId: { userId: actor.userId, projectId } };
  if (hidden) {
    await prisma.$transaction([
      prisma.projectHide.upsert({ where: key, create: { userId: actor.userId, projectId }, update: {} }),
      prisma.projectPin.deleteMany({ where: { userId: actor.userId, projectId } }),
    ]);
  } else {
    await prisma.projectHide.deleteMany({ where: { userId: actor.userId, projectId } });
  }
}

/** Ids der Projekte, die die Person ausgeblendet hat. */
export async function hiddenProjectIds(userId: string): Promise<Set<string>> {
  return new Set((await prisma.projectHide.findMany({ where: { userId }, select: { projectId: true } })).map((h) => h.projectId));
}

/** Ist das Projekt für diese Person ausgeblendet? (Projektkopf) */
export async function isProjectHidden(actor: Actor, projectId: string): Promise<boolean> {
  return (await prisma.projectHide.count({ where: { userId: actor.userId, projectId } })) > 0;
}

/**
 * Projekte, deren Aufgaben und Termine die Person gerade nicht angehen:
 * selbst ausgeblendete und archivierte (dort ruht alles). Für „Heute“, die
 * Zähler der Navigation und die Erinnerungen.
 */
export async function quietProjectIds(userId: string): Promise<Set<string>> {
  const [hidden, archived] = await Promise.all([
    hiddenProjectIds(userId),
    prisma.project.findMany({ where: { archivedAt: { not: null } }, select: { id: true } }),
  ]);
  for (const p of archived) hidden.add(p.id);
  return hidden;
}

/**
 * Wie `quietProjectIds`, aber je Seitendarstellung nur einmal geladen (React
 * `cache`; Layout-Zähler, „Heute“ und Aufgabenliste der Übersicht fragen es
 * sonst dreimal ab). Außerhalb einer Darstellung (Actions, Worker) ohne
 * Wirkung. Nur lesen, nicht verändern.
 */
export const quietProjectIdsOfRender = cache(async (userId: string): Promise<readonly string[]> => [...(await quietProjectIds(userId))]);
