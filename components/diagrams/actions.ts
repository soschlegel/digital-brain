"use server";

/**
 * Server Actions der Grafiken: lesen nur das Formular und rufen die Dienste
 * (lib/diagrams/service.ts), die Rechte und Eingaben prüfen. Weiterleitungen
 * werden serverseitig aus der Datenbank gebildet, nie aus Client-Angaben.
 */
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";

import { field, runAction, type ActionState } from "@/lib/action";
import { requireActor } from "@/lib/auth/session";
import { parseMoveTargetField } from "@/lib/content/move";
import { createDiagram, deleteDiagram, moveDiagram, renameDiagram, restoreDiagramVersion } from "@/lib/diagrams/service";
import { prisma } from "@/lib/prisma";

/** Adresse der Übersicht am Ort einer Grafik (Projekt oder Topic). */
async function locationPath(projectId: string, topicId: string | null): Promise<string> {
  const project = await prisma.project.findUnique({ where: { id: projectId }, select: { slug: true } });
  if (!project) return "/projekte";
  if (!topicId) return `/projekte/${project.slug}/grafiken`;
  const topic = await prisma.topic.findUnique({ where: { id: topicId }, select: { slug: true } });
  return topic ? `/projekte/${project.slug}/topics/${topic.slug}/grafiken` : `/projekte/${project.slug}/grafiken`;
}

export async function createDiagramAction(target: { projectId: string; topicId: string | null }, _s: ActionState, form: FormData): Promise<ActionState> {
  let path = "";
  const res = await runAction(async () => {
    const actor = await requireActor();
    const kind = field(form, "kind");
    const d = await createDiagram(actor, {
      projectId: target.projectId,
      topicId: target.topicId,
      title: field(form, "title"),
      kind: kind === "EXCALIDRAW" ? "EXCALIDRAW" : "MERMAID",
      template: kind === "EXCALIDRAW" ? undefined : field(form, "template") || undefined,
    });
    path = `${await locationPath(d.projectId, d.topicId)}/${d.id}`;
  });
  if (!res.ok) return res;
  revalidatePath("/projekte", "layout");
  redirect(path);
}

export async function renameDiagramAction(diagramId: string, _s: ActionState, form: FormData): Promise<ActionState> {
  const res = await runAction(async () => {
    await renameDiagram(await requireActor(), diagramId, field(form, "title"));
    return { message: "Umbenannt." };
  });
  revalidatePath("/projekte", "layout");
  return res;
}

/** Verschieben; danach zur Grafik am neuen Ort (auch in einem anderen Projekt). */
export async function moveDiagramAction(diagramId: string, _s: ActionState, form: FormData): Promise<ActionState> {
  let path = "";
  const res = await runAction(async () => {
    const raw = field(form, "target");
    const to = await moveDiagram(await requireActor(), diagramId, raw ? parseMoveTargetField(raw) : field(form, "topicId") || null);
    path = `${await locationPath(to.projectId, to.topicId)}/${diagramId}`;
  });
  if (!res.ok) return res;
  revalidatePath("/projekte", "layout");
  redirect(path);
}

export async function deleteDiagramAction(diagramId: string, _s: ActionState): Promise<ActionState> {
  const res = await runAction(async () => {
    await deleteDiagram(await requireActor(), diagramId);
    return { message: "Gelöscht." };
  });
  revalidatePath("/projekte", "layout");
  return res;
}

/** Wiederherstellen; liefert die neue Versionsnummer in `message`. */
export async function restoreDiagramVersionAction(diagramId: string, version: number): Promise<ActionState> {
  const res = await runAction(async () => {
    const r = await restoreDiagramVersion(await requireActor(), diagramId, version);
    return { message: String(r.version) };
  });
  revalidatePath("/projekte", "layout");
  return res;
}
