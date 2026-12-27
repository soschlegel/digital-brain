import { DiagramOverview } from "@/components/diagrams/diagram-overview";
import { wantsInboxNew } from "@/components/inbox/inbox-parts";
import { atLeast } from "@/lib/access";
import { parsePage } from "@/lib/pages";

import { loadProjectContent } from "../../load";

/** Grafiken direkt am Projekt. Rechte: loadProjectContent (mind. VIEWER), Schreiben ab EDITOR. */
export default async function ProjectDiagramsPage({ params, searchParams }: { params: Promise<{ projectSlug: string }>; searchParams: Promise<{ eingang?: string | string[]; seite?: string | string[] }> }) {
  const { projectSlug } = await params;
  const { actor, project, role, view } = await loadProjectContent(projectSlug);
  const { eingang, seite } = await searchParams;
  return (
    <DiagramOverview
      actor={actor}
      view={view}
      topicId={null}
      basePath={`/projekte/${project.slug}/grafiken`}
      canEdit={atLeast(role, "EDITOR")}
      inboxNew={wantsInboxNew(eingang)}
      page={parsePage(seite)}
    />
  );
}
