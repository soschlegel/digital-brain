import { DiagramOverview } from "@/components/diagrams/diagram-overview";
import { atLeast } from "@/lib/access";

import { loadTopicContent } from "../../../load";

/** Grafiken eines Topics. Rechte: loadTopicContent (mind. VIEWER), Schreiben ab EDITOR. */
export default async function TopicDiagramsPage({ params }: { params: Promise<{ projectSlug: string; topicSlug: string }> }) {
  const { projectSlug, topicSlug } = await params;
  const { actor, project, topic, role, view } = await loadTopicContent(projectSlug, topicSlug);
  return (
    <DiagramOverview
      actor={actor}
      view={view}
      topicId={topic.id}
      basePath={`/projekte/${project.slug}/topics/${topic.slug}/grafiken`}
      canEdit={atLeast(role, "EDITOR")}
    />
  );
}
