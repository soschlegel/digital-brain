import { PlaceActivity } from "@/components/places/place-overview";

import { loadTopic } from "../../load";

/**
 * Übersicht eines Topics — nur Inhalt: Beschreibung, zuletzt Geändertes und
 * offene Aufgaben. Einstellungen auf eigenen Unterseiten (Abschnittsleiste).
 */
export default async function TopicOverviewPage({ params }: { params: Promise<{ projectSlug: string; topicSlug: string }> }) {
  const { projectSlug, topicSlug } = await params;
  const { actor, view, topic } = await loadTopic(projectSlug, topicSlug);

  return (
    <div className="flex flex-col gap-7">
      {topic.description ? <p className="max-w-3xl whitespace-pre-line">{topic.description}</p> : <p className="muted">Keine Beschreibung.</p>}
      <PlaceActivity actor={actor} projectId={view.project.id} topicId={topic.id} tasksHref={`/projekte/${view.project.slug}/topics/${topic.slug}/aufgaben`} />
    </div>
  );
}
