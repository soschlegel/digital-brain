import { DiagramDetail } from "@/components/diagrams/diagram-detail";

import { loadProjectContent } from "../../../load";

/** Eine Grafik am Projekt. Rechte: loadProjectContent (mind. VIEWER) und lib/diagrams. */
export default async function ProjectDiagramPage({
  params,
  searchParams,
}: {
  params: Promise<{ projectSlug: string; diagramId: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { projectSlug, diagramId } = await params;
  const { actor, project } = await loadProjectContent(projectSlug);
  return (
    <DiagramDetail
      actor={actor}
      projectId={project.id}
      projectSlug={project.slug}
      topic={null}
      diagramId={diagramId}
      searchParams={await searchParams}
    />
  );
}
