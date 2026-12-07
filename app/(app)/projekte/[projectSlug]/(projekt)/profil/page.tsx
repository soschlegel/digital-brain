import { notFound } from "next/navigation";

import { ProjectProfile } from "@/components/places/place-settings";
import { canSetProjectPrivacy } from "@/lib/access";
import { countReadableProjectRepos } from "@/lib/git/service";
import { projectColorOf } from "@/lib/projects/colors";

import { loadProject } from "../../load";

/** Einstellungen → Profil des Projekts (nur Verwalter, sonst 404). */
export default async function ProjectProfilePage({ params }: { params: Promise<{ projectSlug: string }> }) {
  const { projectSlug } = await params;
  const { actor, view } = await loadProject(projectSlug);
  if (!view.canManage) notFound();
  const repoCount = await countReadableProjectRepos(actor, view.project.id);
  return (
    <ProjectProfile project={view.project} color={projectColorOf(view.project)} repoCount={repoCount} showPrivacy={canSetProjectPrivacy(actor, view.ctx)} archived={view.archived} canArchive={view.canArchive} />
  );
}
