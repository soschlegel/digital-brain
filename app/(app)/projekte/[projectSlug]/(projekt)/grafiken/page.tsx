import { ComingSoon } from "@/components/coming-soon";

import { loadProjectContent } from "../../load";

/** PLATZHALTER — wird vom Bereich Grafiken ersetzt. Rechte: loadProjectContent (mind. VIEWER). */
export default async function ProjectDiagramsPage({ params }: { params: Promise<{ projectSlug: string }> }) {
  const { projectSlug } = await params;
  await loadProjectContent(projectSlug);
  return (
    <ComingSoon title="Grafiken">
      <p className="muted">Mermaid- und Excalidraw-Grafiken mit Versionen.</p>
    </ComingSoon>
  );
}