import { notFound } from "next/navigation";

import { MembersPanel } from "@/components/members-panel";
import { canAdministrate } from "@/lib/access";
import { prisma } from "@/lib/prisma";
import { listMemberCandidates, listProjectMembers, PROJECT_MEMBER_ROLES } from "@/lib/projects/service";

import { removeProjectMemberAction, setProjectMemberAction } from "../../../actions";
import { loadProject } from "../../load";

export default async function ProjectMembersPage({ params }: { params: Promise<{ projectSlug: string }> }) {
  const { projectSlug } = await params;
  const { actor, view } = await loadProject(projectSlug);
  if (!view.canManage) notFound();
  const [members, candidates, owner] = await Promise.all([
    listProjectMembers(actor, view.project.id),
    // Auswahlliste aller Nutzer nur für Admins; Manager geben die E-Mail ein.
    canAdministrate(actor) ? listMemberCandidates(actor) : Promise.resolve(null),
    prisma.user.findUnique({ where: { id: view.project.ownerId }, select: { email: true } }),
  ]);
  const projectId = view.project.id;

  return (
    <MembersPanel
      title="Projektmitglieder"
      hint="Die Projekt-Rolle gilt für Inhalte am Projekt und für alle Topics, sofern dort keine eigene Topic-Rolle gesetzt ist."
      members={members}
      candidates={candidates}
      roles={PROJECT_MEMBER_ROLES}
      setAction={setProjectMemberAction.bind(null, projectId)}
      removeAction={(userId) => removeProjectMemberAction.bind(null, projectId, userId)}
      ownerEmail={owner?.email ?? ""}
    />
  );
}
