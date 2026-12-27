import { PlaceActivity } from "@/components/places/place-overview";
import { LinkedTasks } from "@/components/tasks/place-links";
import { atLeast } from "@/lib/access";

import { loadTopic } from "../../load";

/**
 * Übersicht eines Topics — nur Inhalt: Beschreibung, zuletzt Geändertes und
 * offene Aufgaben. Einstellungen auf eigenen Unterseiten (Abschnittsleiste).
 */
export default async function TopicOverviewPage({ params }: { params: Promise<{ projectSlug: string; topicSlug: string }> }) {
  const { projectSlug, topicSlug } = await params;
  const { actor, view, topic, role } = await loadTopic(projectSlug, topicSlug);
  const base = `/projekte/${view.project.slug}/topics/${topic.slug}`;

  return (
    <div className="flex flex-col gap-7">
      {topic.description && <p className="max-w-3xl whitespace-pre-line">{topic.description}</p>}
      {/* Rolle ist schon durch das Archiv gedeckelt (lib/access): archiviert → kein Anlegen. */}
      <PlaceActivity actor={actor} projectId={view.project.id} topicId={topic.id} tasksHref={`${base}/aufgaben`} createBase={atLeast(role, "EDITOR") ? base : null} archived={view.archived || topic.archivedAt !== null} />
      <LinkedTasks actor={actor} projectId={view.project.id} topicId={topic.id} />
    </div>
  );
}
