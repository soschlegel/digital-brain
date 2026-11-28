import { ComingSoon } from "@/components/coming-soon";

import { loadTopicContent } from "../../../load";

/** PLATZHALTER — wird vom Bereich Dateien ersetzt. Rechte: loadTopicContent (mind. VIEWER). */
export default async function TopicFilesPage({ params }: { params: Promise<{ projectSlug: string; topicSlug: string }> }) {
  const { projectSlug, topicSlug } = await params;
  await loadTopicContent(projectSlug, topicSlug);
  return (
    <ComingSoon title="Dateien">
      <p className="muted">Dateien hochladen, ordnen und herunterladen.</p>
    </ComingSoon>
  );
}