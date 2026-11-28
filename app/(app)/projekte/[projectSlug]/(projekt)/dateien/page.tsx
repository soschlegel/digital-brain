import { ComingSoon } from "@/components/coming-soon";

import { loadProjectContent } from "../../load";

/** PLATZHALTER — wird vom Bereich Dateien ersetzt. Rechte: loadProjectContent (mind. VIEWER). */
export default async function ProjectFilesPage({ params }: { params: Promise<{ projectSlug: string }> }) {
  const { projectSlug } = await params;
  await loadProjectContent(projectSlug);
  return (
    <ComingSoon title="Dateien">
      <p className="muted">Dateien hochladen, ordnen und herunterladen.</p>
    </ComingSoon>
  );
}