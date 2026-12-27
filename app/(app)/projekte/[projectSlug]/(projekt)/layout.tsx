import Link from "next/link";

import { ArchivedBadge } from "@/components/archived-badge";
import { ArchivedNotice } from "@/components/places/archived-notice";
import { COMPACT_HIDE, COMPACT_TITLE, EDITOR_HIDE, RoleTag } from "@/components/role-tag";
import { PrivateBadge } from "@/components/private-badge";
import { PlaceSections } from "@/components/shell/place-sections";
import { ProjectHeadActions } from "@/components/shell/project-head-actions";
import { ProjectTile } from "@/components/shell/project-color";
import { isProjectHidden } from "@/lib/navigation/hidden";
import { isProjectPinned } from "@/lib/navigation/service";
import { placeCounts } from "@/lib/content/place-counts";
import { placeSections } from "@/lib/projects/sections";
import { projectColorOf } from "@/lib/projects/colors";
import { projectIconOf } from "@/lib/projects/icons";

import { loadProject } from "../load";

export default async function ProjectLayout({ children, params }: { children: React.ReactNode; params: Promise<{ projectSlug: string }> }) {
  const { projectSlug } = await params;
  const { actor, view } = await loadProject(projectSlug);
  const [pinned, hidden, counts] = await Promise.all([isProjectPinned(actor, view.project.id), isProjectHidden(actor, view.project.id), placeCounts(view, null)]);
  const sections = placeSections({ base: `/projekte/${view.project.slug}`, counts, canManage: view.canManage });

  return (
    // group/place: Detailseiten (Notiz, Link, Datei, Grafik) tragen data-compact-head;
    // am Handy fällt dann das Rollen-Etikett im Kopf weg (es steht dort unter „Mehr“).
    <div className="group/place flex flex-col gap-4 max-sm:gap-2">
      {/* Am Handy steht das Rollen-Etikett in der Zeile des Rücksprungs, breit neben dem Namen (order). */}
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <p className={`w-full text-sm text-muted max-sm:w-auto max-sm:flex-1 ${EDITOR_HIDE}`}>
          <Link href="/projekte" className="hover:underline">
            Projekte
          </Link>
        </p>
        <RoleTag role={view.role} archivedManager={view.archived && view.canManage} testId="project-role" className={`sm:order-2 ${COMPACT_HIDE}`} />
        <div className="flex min-h-9 min-w-0 flex-wrap items-center gap-x-3 gap-y-1.5 max-sm:flex-1 max-sm:basis-[calc(100%-4rem)] sm:order-1">
          <ProjectTile color={projectColorOf(view.project)} icon={projectIconOf(view.project)} name={view.project.name} size="lg" />
          <h1 className={`min-w-0 text-xl font-semibold [overflow-wrap:anywhere] max-sm:flex-1 sm:text-[1.375rem] ${COMPACT_TITLE}`} data-testid="project-title" data-project-id={view.project.id}>
            {view.project.name}
          </h1>
          {view.archived && <ArchivedBadge />}
          {view.project.isPrivate && <PrivateBadge />}
        </div>
        {/* Am Handy hinter „…“, auf Detailseiten ganz weg (wie die Rolle), damit der Inhalt höher beginnt. */}
        <span className={`contents sm:[&_button]:order-3 ${COMPACT_HIDE}`}>
          <ProjectHeadActions projectId={view.project.id} projectName={view.project.name} pinned={pinned} hidden={hidden} />
        </span>
      </div>
      {view.archived && <ArchivedNotice projectId={view.project.id} profileHref={view.canArchive ? `/projekte/${view.project.slug}/profil#archiv` : null} />}
      <div className="flex flex-col gap-4 xl:flex-row xl:gap-8">
        <PlaceSections content={sections.content} settings={sections.settings} />
        <div className="min-w-0 flex-1">{children}</div>
      </div>
    </div>
  );
}
