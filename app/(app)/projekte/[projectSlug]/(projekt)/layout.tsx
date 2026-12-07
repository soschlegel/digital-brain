import Link from "next/link";

import { RoleTag } from "@/components/role-tag";
import { PrivateBadge } from "@/components/private-badge";
import { PinButton } from "@/components/shell/pin-button";
import { PlaceSections } from "@/components/shell/place-sections";
import { ProjectTile } from "@/components/shell/project-color";
import { isProjectPinned } from "@/lib/navigation/service";
import { placeCounts } from "@/lib/content/place-counts";
import { placeSections } from "@/lib/projects/sections";
import { projectColorOf } from "@/lib/projects/colors";
import { projectIconOf } from "@/lib/projects/icons";

import { loadProject } from "../load";

export default async function ProjectLayout({ children, params }: { children: React.ReactNode; params: Promise<{ projectSlug: string }> }) {
  const { projectSlug } = await params;
  const { actor, view } = await loadProject(projectSlug);
  const [pinned, counts] = await Promise.all([isProjectPinned(actor, view.project.id), placeCounts(view, null)]);
  const sections = placeSections({ base: `/projekte/${view.project.slug}`, counts, canManage: view.canManage });

  return (
    <div className="flex flex-col gap-4">
      <div>
        <p className="text-sm text-muted">
          <Link href="/projekte" className="hover:underline">
            Projekte
          </Link>
        </p>
        <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1.5">
          <ProjectTile color={projectColorOf(view.project)} icon={projectIconOf(view.project)} size="lg" />
          <h1 className="text-xl font-semibold sm:text-[1.375rem]" data-testid="project-title">
            {view.project.name}
          </h1>
          {view.project.isPrivate && <PrivateBadge />}
          <RoleTag role={view.role} testId="project-role" />
          <PinButton projectId={view.project.id} pinned={pinned} />
        </div>
      </div>
      <div className="flex flex-col gap-4 xl:flex-row xl:gap-8">
        <PlaceSections content={sections.content} settings={sections.settings} />
        <div className="min-w-0 flex-1">{children}</div>
      </div>
    </div>
  );
}
