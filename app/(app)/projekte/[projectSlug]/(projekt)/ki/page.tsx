import { notFound } from "next/navigation";

import { PlaceLlmPage } from "@/components/places/place-settings";

import { loadProject } from "../../load";

/** Einstellungen → KI-Auswertung des Projekts (nur Verwalter, sonst 404). */
export default async function ProjectLlmPage({ params }: { params: Promise<{ projectSlug: string }> }) {
  const { projectSlug } = await params;
  const { actor, view } = await loadProject(projectSlug);
  if (!view.canManage) notFound();
  return <PlaceLlmPage actor={actor} projectId={view.project.id} archived={view.archived} />;
}
