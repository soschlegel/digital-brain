import { ComingSoon } from "@/components/coming-soon";

import { loadTopicContent } from "../../../load";

/** PLATZHALTER — wird vom Bereich Repos ersetzt. Rechte: loadTopicContent (mind. VIEWER). */
export default async function TopicReposPage({ params }: { params: Promise<{ projectSlug: string; topicSlug: string }> }) {
  const { projectSlug, topicSlug } = await params;
  await loadTopicContent(projectSlug, topicSlug);
  return (
    <ComingSoon title="Repos">
      <p className="muted">Eigene Git-Repos und Spiegel externer Repos.</p>
    </ComingSoon>
  );
}