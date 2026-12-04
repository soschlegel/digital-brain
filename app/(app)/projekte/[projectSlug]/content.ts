import type { MemberRole, Project, Topic } from "@prisma/client";

import { atLeast, listWritablePlaces, type Actor } from "@/lib/access";
import type { ContentPlace } from "@/lib/content/links";
import type { MoveChoiceProject } from "@/lib/content/move-text";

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
  /**
   * Ziele zum Verschieben: alle Orte mit Schreibrecht, auch in anderen
   * Projekten (lib/access listWritablePlaces). Erst bei Bedarf geladen —
   * nur Detailseiten mit Schreibrecht brauchen sie.
   */
  moveChoices: () => Promise<MoveChoiceProject[]>;
};

function lazyMoveChoices(actor: Actor): ContentCtx["moveChoices"] {
  let cached: Promise<MoveChoiceProject[]> | null = null;
  return () =>
    (cached ??= listWritablePlaces(actor).then((list) =>
      list.map((p) => ({ id: p.id, name: p.name, slug: p.slug, places: p.places.map((pl) => ({ topicId: pl.topicId, topicName: pl.topicName })) })),
    ));
}

export async function projectContentCtx(projectSlug: string): Promise<ContentCtx> {
  const { actor, project, role } = await loadProjectContent(projectSlug);
  return {
    actor,
    project,
    topic: null,
    role,
    canEdit: atLeast(role, "EDITOR"),
    place: { projectSlug: project.slug },
    moveChoices: lazyMoveChoices(actor),
  };
}

export async function topicContentCtx(projectSlug: string, topicSlug: string): Promise<ContentCtx> {
  const { actor, project, topic, role } = await loadTopicContent(projectSlug, topicSlug);
  return {
    actor,
    project,
    topic,
    role,
    canEdit: atLeast(role, "EDITOR"),
    place: { projectSlug: project.slug, topicSlug: topic.slug },
    moveChoices: lazyMoveChoices(actor),
  };
}
