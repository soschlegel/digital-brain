import type { MemberRole, Project, Topic } from "@prisma/client";

import { atLeast, type Actor, type ProjectView } from "@/lib/access";
import type { ContentPlace } from "@/lib/content/links";

import { loadProjectContent, loadTopicContent } from "./load";

/**
 * Gemeinsamer Kontext der Inhaltsseiten (Notizen, Dateien) auf Projekt- und
 * Topic-Ebene. Rechte kommen aus loadProjectContent/loadTopicContent
 * (mind. VIEWER, sonst 404).
 */
export type ContentCtx = {
  actor: Actor;
  project: Project;
  topic: Topic | null;
  role: MemberRole;
  canEdit: boolean;
  place: ContentPlace;
  /** Ziele zum Verschieben (Orte desselben Projekts mit EDITOR-Recht). */
  moveTargets: Array<{ topicId: string | null; label: string }>;
};

function moveTargets(view: ProjectView): ContentCtx["moveTargets"] {
  const out: ContentCtx["moveTargets"] = [];
  if (atLeast(view.role, "EDITOR")) out.push({ topicId: null, label: `Projekt (ohne Topic)` });
  for (const t of view.topics) {
    if (atLeast(view.topicRoles.get(t.id) ?? "NONE", "EDITOR")) out.push({ topicId: t.id, label: `Topic: ${t.name}` });
  }
  return out;
}

export async function projectContentCtx(projectSlug: string): Promise<ContentCtx> {
  const { actor, project, role, view } = await loadProjectContent(projectSlug);
  return {
    actor,
    project,
    topic: null,
    role,
    canEdit: atLeast(role, "EDITOR"),
    place: { projectSlug: project.slug },
    moveTargets: moveTargets(view),
  };
}

export async function topicContentCtx(projectSlug: string, topicSlug: string): Promise<ContentCtx> {
  const { actor, project, topic, role, view } = await loadTopicContent(projectSlug, topicSlug);
  return {
    actor,
    project,
    topic,
    role,
    canEdit: atLeast(role, "EDITOR"),
    place: { projectSlug: project.slug, topicSlug: topic.slug },
    moveTargets: moveTargets(view),
  };
}
