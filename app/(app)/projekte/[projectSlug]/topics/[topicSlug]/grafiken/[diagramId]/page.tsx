import { DiagramDetail } from "@/components/diagrams/diagram-detail";

import { loadTopicContent } from "../../../../load";

/** Eine Grafik an einem Topic. Rechte: loadTopicContent (mind. VIEWER) und lib/diagrams. */
export default async function TopicDiagramPage({
  params,
  searchParams,
}: {
  params: Promise<{ projectSlug: string; topicSlug: string; diagramId: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { projectSlug, topicSlug, diagramId } = await params;
  const { actor, project, topic } = await loadTopicContent(projectSlug, topicSlug);
  return (
    <DiagramDetail
      actor={actor}
      projectId={project.id}
      projectSlug={project.slug}
      topic={{ id: topic.id, slug: topic.slug }}
      diagramId={diagramId}
      searchParams={await searchParams}
    />
  );
}
