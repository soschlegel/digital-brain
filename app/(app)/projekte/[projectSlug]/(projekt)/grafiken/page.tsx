import { DiagramOverview } from "@/components/diagrams/diagram-overview";
import { atLeast } from "@/lib/access";
import { parsePage } from "@/lib/pages";

import { loadProjectContent } from "../../load";

/** Grafiken direkt am Projekt. Rechte: loadProjectContent (mind. VIEWER), Schreiben ab EDITOR. */
export default async function ProjectDiagramsPage({ params, searchParams }: { params: Promise<{ projectSlug: string }>; searchParams: Promise<{ seite?: string | string[] }> }) {
  const { projectSlug } = await params;
  const { actor, project, role, view } = await loadProjectContent(projectSlug);
  return (
    <DiagramOverview
      actor={actor}
      view={view}
      topicId={null}
      basePath={`/projekte/${project.slug}/grafiken`}
      canEdit={atLeast(role, "EDITOR")}
      page={parsePage((await searchParams).seite)}
    />
  );
}
