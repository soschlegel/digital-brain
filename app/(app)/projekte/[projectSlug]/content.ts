import type { MemberRole, Project, Topic } from "@/lib/generated/prisma/client";

import { atLeast, type Actor, type ProjectView } from "@/lib/access";
import type { ContentPlace } from "@/lib/content/links";
import type { MoveChoiceProject } from "@/lib/content/move-text";
import { listMoveChoices } from "@/lib/places/choices";

import { loadProjectContent, loadTopicContent } from "./load";

/**
 * Gemeinsamer Kontext der Inhaltsseiten (Notizen, Dateien) auf Projekt- und
 * Topic-Ebene. Rechte kommen aus loadProjectContent/loadTopicContent
 * (mind. VIEWER, sonst 404).
 */
export type ContentCtx = {
  actor: Actor;
  /** Sicht aufs Projekt (sichtbare Topics, Rollen) — für Zählungen über Orte ohne zweites Laden der Rechte. */
  view: ProjectView;
  project: Project;
  topic: Topic | null;
  role: MemberRole;
  /** Verwalter eines archivierten Projekts (nur fürs Etikett der Rolle, components/role-tag.tsx). */
  archivedManager: boolean;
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
    (cached ??= listMoveChoices(actor));
}

export async function projectContentCtx(projectSlug: string): Promise<ContentCtx> {
  const { actor, project, role, view } = await loadProjectContent(projectSlug);
  return {
    actor,
    view,
    project,
    topic: null,
    role,
    archivedManager: view.archived && view.canManage,
    canEdit: atLeast(role, "EDITOR"),
    place: { projectSlug: project.slug },
    moveChoices: lazyMoveChoices(actor),
  };
}

export async function topicContentCtx(projectSlug: string, topicSlug: string): Promise<ContentCtx> {
  const { actor, project, topic, role, view, canManage } = await loadTopicContent(projectSlug, topicSlug);
  return {
    actor,
    view,
    project,
    topic,
    role,
    archivedManager: view.archived && canManage,
    canEdit: atLeast(role, "EDITOR"),
    place: { projectSlug: project.slug, topicSlug: topic.slug },
    moveChoices: lazyMoveChoices(actor),
  };
}
