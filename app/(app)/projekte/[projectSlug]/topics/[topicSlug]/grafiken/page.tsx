import { ComingSoon } from "@/components/coming-soon";

import { loadTopicContent } from "../../../load";

/** PLATZHALTER — wird vom Bereich Grafiken ersetzt. Rechte: loadTopicContent (mind. VIEWER). */
export default async function TopicDiagramsPage({ params }: { params: Promise<{ projectSlug: string; topicSlug: string }> }) {
  const { projectSlug, topicSlug } = await params;
  await loadTopicContent(projectSlug, topicSlug);
  return (
    <ComingSoon title="Grafiken">
      <p className="muted">Mermaid- und Excalidraw-Grafiken mit Versionen.</p>
    </ComingSoon>
  );
}