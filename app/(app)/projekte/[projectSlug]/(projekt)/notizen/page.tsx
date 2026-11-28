import { ComingSoon } from "@/components/coming-soon";

import { loadProjectContent } from "../../load";

/** PLATZHALTER — wird vom Bereich Notizen ersetzt. Rechte: loadProjectContent (mind. VIEWER). */
export default async function ProjectNotesPage({ params }: { params: Promise<{ projectSlug: string }> }) {
  const { projectSlug } = await params;
  await loadProjectContent(projectSlug);
  return (
    <ComingSoon title="Notizen">
      <p className="muted">Markdown-Notizen mit Vorschau und Versionen.</p>
    </ComingSoon>
  );
}