import Link from "next/link";

import { RoleTag } from "@/components/role-tag";
import { Tabs } from "@/components/nav-links";
import { PrivateBadge } from "@/components/private-badge";
import { PinButton } from "@/components/shell/pin-button";
import { ProjectTile } from "@/components/shell/project-color";
import { isProjectPinned } from "@/lib/navigation/service";
import { projectColorOf } from "@/lib/projects/colors";

import { loadProject } from "../load";

export default async function ProjectLayout({ children, params }: { children: React.ReactNode; params: Promise<{ projectSlug: string }> }) {
  const { projectSlug } = await params;
  const { actor, view } = await loadProject(projectSlug);
  const pinned = await isProjectPinned(actor, view.project.id);
  const base = `/projekte/${view.project.slug}`;
  const tabs = [{ href: base, label: "Übersicht", exact: true }];
  if (view.role !== "NONE") {
    tabs.push(
      { href: `${base}/notizen`, label: "Notizen", exact: false },
      { href: `${base}/aufgaben`, label: "Aufgaben", exact: false },
      { href: `${base}/links`, label: "Links", exact: false },
      { href: `${base}/dateien`, label: "Dateien", exact: false },
      { href: `${base}/grafiken`, label: "Grafiken", exact: false },
      { href: `${base}/repos`, label: "Repos", exact: false },
    );
  }
  if (view.canManage) tabs.push({ href: `${base}/mitglieder`, label: "Mitglieder", exact: false });

  return (
    <div className="flex flex-col gap-4">
      <div>
        <p className="text-sm text-muted">
          <Link href="/projekte" className="hover:underline">
            Projekte
          </Link>
        </p>
        <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1.5">
          <ProjectTile color={projectColorOf(view.project)} size="lg" />
          <h1 className="text-xl font-semibold sm:text-[1.375rem]" data-testid="project-title">
            {view.project.name}
          </h1>
          {view.project.isPrivate && <PrivateBadge />}
          <RoleTag role={view.role} testId="project-role" />
          <PinButton projectId={view.project.id} pinned={pinned} />
        </div>
      </div>
      <Tabs items={tabs} />
      {children}
    </div>
  );
}
