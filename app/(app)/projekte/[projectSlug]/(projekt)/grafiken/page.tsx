import { DiagramOverview } from "@/components/diagrams/diagram-overview";
import { atLeast } from "@/lib/access";

import { loadProjectContent } from "../../load";

/** Grafiken direkt am Projekt. Rechte: loadProjectContent (mind. VIEWER), Schreiben ab EDITOR. */
export default async function ProjectDiagramsPage({ params }: { params: Promise<{ projectSlug: string }> }) {
  const { projectSlug } = await params;
  const { actor, project, role, view } = await loadProjectContent(projectSlug);
  return (
    <DiagramOverview
      actor={actor}
      view={view}
      topicId={null}
      basePath={`/projekte/${project.slug}/grafiken`}
      canEdit={atLeast(role, "EDITOR")}
    />
  );
}
