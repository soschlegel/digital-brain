import { ComingSoon } from "@/components/coming-soon";

import { loadTopicContent } from "../../../load";

/** PLATZHALTER — wird vom Bereich Notizen ersetzt. Rechte: loadTopicContent (mind. VIEWER). */
export default async function TopicNotesPage({ params }: { params: Promise<{ projectSlug: string; topicSlug: string }> }) {
  const { projectSlug, topicSlug } = await params;
  await loadTopicContent(projectSlug, topicSlug);
  return (
    <ComingSoon title="Notizen">
      <p className="muted">Markdown-Notizen mit Vorschau und Versionen.</p>
    </ComingSoon>
  );
}