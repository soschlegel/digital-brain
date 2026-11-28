import { ComingSoon } from "@/components/coming-soon";

import { loadProjectContent } from "../../load";

/** PLATZHALTER — wird vom Bereich Repos ersetzt. Rechte: loadProjectContent (mind. VIEWER). */
export default async function ProjectReposPage({ params }: { params: Promise<{ projectSlug: string }> }) {
  const { projectSlug } = await params;
  await loadProjectContent(projectSlug);
  return (
    <ComingSoon title="Repos">
      <p className="muted">Eigene Git-Repos und Spiegel externer Repos.</p>
    </ComingSoon>
  );
}