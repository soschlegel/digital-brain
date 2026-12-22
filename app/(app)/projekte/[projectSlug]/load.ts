import { notFound } from "next/navigation";
import { cache } from "react";

import { atLeast, requireProjectViewBySlug, requireTopicView } from "@/lib/access";
import { requirePageActor } from "@/lib/auth/session";
import { NotFoundError } from "@/lib/errors";

/**
 * Laden für Projekt- und Topicseiten (je Anfrage gecacht, damit Layout und
 * Seite nur einmal fragen). Unsichtbares → 404. Für die Seiten der
 * Fachbereiche: `loadProjectContent` / `loadTopicContent` liefern Akteur,
 * Projekt bzw. Topic und die wirksame Rolle für Inhalte.
 */
export const loadProject = cache(async (projectSlug: string) => {
  const actor = await requirePageActor();
  try {
    const view = await requireProjectViewBySlug(actor, decodeURIComponent(projectSlug));
    return { actor, view };
  } catch (err) {
    if (err instanceof NotFoundError) notFound();
    throw err;
  }
});

export const loadTopic = cache(async (projectSlug: string, topicSlug: string) => {
  const { actor, view } = await loadProject(projectSlug);
  try {
    const t = await requireTopicView(actor, view.project.id, decodeURIComponent(topicSlug));
    return { actor, ...t };
  } catch (err) {
    if (err instanceof NotFoundError) notFound();
    throw err;
  }
});

/** Inhalte direkt am Projekt: mindestens VIEWER, sonst 404. */
export async function loadProjectContent(projectSlug: string) {
  const { actor, view } = await loadProject(projectSlug);
  if (!atLeast(view.role, "VIEWER")) notFound();
  return { actor, project: view.project, role: view.role, view };
}

/** Inhalte eines Topics: mindestens VIEWER (sonst wäre das Topic unsichtbar). */
export async function loadTopicContent(projectSlug: string, topicSlug: string) {
  const { actor, view, topic, role, canManage } = await loadTopic(projectSlug, topicSlug);
  return { actor, project: view.project, topic, role, view, canManage };
}
