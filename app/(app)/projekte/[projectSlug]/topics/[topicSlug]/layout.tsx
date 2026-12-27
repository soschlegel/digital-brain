import Link from "next/link";

import { ArchivedBadge } from "@/components/archived-badge";
import { ArchivedNotice, ArchivedTopicNotice } from "@/components/places/archived-notice";
import { COMPACT_HIDE, COMPACT_TITLE, EDITOR_HIDE, RoleTag } from "@/components/role-tag";
import { PrivateBadge } from "@/components/private-badge";
import { offersSharing, PublicShareBadge } from "@/components/shares/share-badge";
import { PlaceSections } from "@/components/shell/place-sections";
import { ProjectTile } from "@/components/shell/project-color";
import { placeCounts } from "@/lib/content/place-counts";
import { placeSections } from "@/lib/projects/sections";
import { projectColorOf } from "@/lib/projects/colors";
import { sharePageHref } from "@/lib/shares/kinds";
import { publicShareBadge } from "@/lib/shares/service";

import { loadTopic } from "../../load";

export default async function TopicLayout({
  children,
  params,
}: {
  children: React.ReactNode;
  params: Promise<{ projectSlug: string; topicSlug: string }>;
}) {
  const { projectSlug, topicSlug } = await params;
  const { actor, view, topic, role, canManage, topicArchived, canArchive } = await loadTopic(projectSlug, topicSlug);
  const [counts, share] = await Promise.all([placeCounts(view, topic.id), publicShareBadge(actor, "TOPIC", topic.id)]);
  const sections = placeSections({ base: `/projekte/${view.project.slug}/topics/${topic.slug}`, counts, canManage, shareHref: share && offersSharing(share) ? sharePageHref("TOPIC", topic.id) : null });

  return (
    // group/place: Detailseiten (Notiz, Link, Datei, Grafik) tragen data-compact-head;
    // am Handy fällt dann das Rollen-Etikett im Kopf weg (es steht dort unter „Mehr“).
    <div className="group/place flex flex-col gap-4 max-sm:gap-2">
      {/* Am Handy steht das Rollen-Etikett in der Zeile des Rücksprungs, breit neben dem Namen (order). */}
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <p className={`flex w-full flex-wrap items-center gap-x-1 text-sm text-muted max-sm:w-auto max-sm:flex-1 ${EDITOR_HIDE}`}>
          <Link href="/projekte" className="hover:underline">
            Projekte
          </Link>
          {" / "}
          <Link href={`/projekte/${view.project.slug}`} className="inline-flex items-center gap-1.5 hover:underline">
            <ProjectTile color={projectColorOf(view.project)} size="dot" />
            {view.project.name}
          </Link>
          {view.archived && <ArchivedBadge className="ml-2" />}
          {view.project.isPrivate && <PrivateBadge className="ml-2" />}
        </p>
        <RoleTag role={role} archivedManager={(view.archived || topicArchived) && canManage} testId="topic-role" className={`sm:order-2 ${COMPACT_HIDE}`} />
        <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 max-sm:w-full sm:order-1">
          <h1 className={`min-w-0 text-xl font-semibold [overflow-wrap:anywhere] sm:text-2xl ${COMPACT_TITLE}`} data-testid="topic-title">
            {topic.name}
          </h1>
          {topicArchived && !view.archived && <ArchivedBadge />}
          {/* Detailseiten (data-compact-head) sagen es selbst am Inhalt: „Topic öffentlich geteilt“. */}
          <div className="empty:hidden group-has-[[data-compact-head]]/place:hidden">
            <PublicShareBadge badge={share} kind="TOPIC" id={topic.id} />
          </div>
        </div>
      </div>
      {view.archived && <ArchivedNotice projectId={view.project.id} profileHref={view.canArchive ? `/projekte/${view.project.slug}/profil#archiv` : null} />}
      {/* Projekt-Archiv hat Vorrang: dann nur dessen Hinweis. */}
      {!view.archived && topicArchived && (
        <ArchivedTopicNotice topicId={topic.id} profileHref={canArchive ? `/projekte/${view.project.slug}/topics/${topic.slug}/profil#archiv` : null} />
      )}
      <div className="flex flex-col gap-4 xl:flex-row xl:gap-8">
        <PlaceSections content={sections.content} settings={sections.settings} />
        <div className="min-w-0 flex-1">{children}</div>
      </div>
    </div>
  );
}
