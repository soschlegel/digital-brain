import { PlaceBackupPage } from "@/components/places/place-settings";

import { loadProject } from "../../load";

/** Einstellungen → Export und Sicherung (alle, die das Projekt sehen; exportiert wird nur Lesbares). */
export default async function ProjectBackupPage({ params }: { params: Promise<{ projectSlug: string }> }) {
  const { projectSlug } = await params;
  const { actor, view } = await loadProject(projectSlug);
  return <PlaceBackupPage actor={actor} projectId={view.project.id} kind="Projekt" showGithub={view.role !== "NONE"} />;
}
