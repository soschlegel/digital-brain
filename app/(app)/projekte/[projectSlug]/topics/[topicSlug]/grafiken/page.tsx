import { DiagramOverview } from "@/components/diagrams/diagram-overview";
import { wantsInboxNew } from "@/components/inbox/inbox-parts";
import { atLeast } from "@/lib/access";
import { parsePage } from "@/lib/pages";

import { loadTopicContent } from "../../../load";

/** Grafiken eines Topics. Rechte: loadTopicContent (mind. VIEWER), Schreiben ab EDITOR. */
export default async function TopicDiagramsPage({ params, searchParams }: { params: Promise<{ projectSlug: string; topicSlug: string }>; searchParams: Promise<{ eingang?: string | string[]; seite?: string | string[] }> }) {
  const { projectSlug, topicSlug } = await params;
  const { actor, project, topic, role, view } = await loadTopicContent(projectSlug, topicSlug);
  const { eingang, seite } = await searchParams;
  return (
    <DiagramOverview
      actor={actor}
      view={view}
      topicId={topic.id}
      basePath={`/projekte/${project.slug}/topics/${topic.slug}/grafiken`}
      canEdit={atLeast(role, "EDITOR")}
      inboxNew={wantsInboxNew(eingang)}
      page={parsePage(seite)}
    />
  );
}
