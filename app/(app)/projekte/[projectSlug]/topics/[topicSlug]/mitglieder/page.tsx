import { notFound } from "next/navigation";

import { MembersPanel } from "@/components/members-panel";
import { PlacePublicShares } from "@/components/shares/place-shares";
import { FORM_WIDTH } from "@/components/ui/page-width";
import { canAdministrate } from "@/lib/access";
import { prisma } from "@/lib/prisma";
import { listMemberCandidates, listTopicMembers, TOPIC_MEMBER_ROLES } from "@/lib/projects/service";

import { removeTopicMemberAction, setTopicMemberAction } from "../../../../actions";
import { loadTopic } from "../../../load";

export default async function TopicMembersPage({ params }: { params: Promise<{ projectSlug: string; topicSlug: string }> }) {
  const { projectSlug, topicSlug } = await params;
  const { actor, view, topic, canManage, topicArchived } = await loadTopic(projectSlug, topicSlug);
  if (!canManage) notFound();
  const isAdmin = canAdministrate(actor);
  const [members, candidates, owner] = await Promise.all([
    listTopicMembers(actor, topic.id),
    // Auswahlliste aller Nutzer nur für Admins; Manager geben die E-Mail ein.
    isAdmin ? listMemberCandidates(actor) : Promise.resolve(null),
    prisma.user.findUnique({ where: { id: view.project.ownerId }, select: { email: true } }),
  ]);

  return (
    <div className={`${FORM_WIDTH} flex flex-col gap-8`}>
    <MembersPanel
      title="Topic-Mitglieder"
      hint="Eine Topic-Rolle ersetzt hier die Projekt-Rolle — auch nach unten. „Kein Zugriff“ blendet das Topic für Projektmitglieder aus. Wer nur hier Mitglied ist, sieht vom Projekt nur den Namen und dieses Topic."
      members={members}
      candidates={candidates}
      roles={TOPIC_MEMBER_ROLES}
      setAction={setTopicMemberAction.bind(null, topic.id)}
      removeAction={(userId) => removeTopicMemberAction.bind(null, topic.id, userId)}
      ownerEmail={owner?.email ?? ""}
      readOnly={view.archived || topicArchived}
      readOnlyTopic={!view.archived && topicArchived}
      // Admins springen von hier zur Benutzerverwaltung (alle Rechte einer Person).
      ownerId={isAdmin ? view.project.ownerId : undefined}
      userHref={isAdmin ? (userId) => `/verwaltung/benutzer/${userId}` : undefined}
    />
    <PlacePublicShares actor={actor} projectId={view.project.id} topicId={topic.id} />
    </div>
  );
}
