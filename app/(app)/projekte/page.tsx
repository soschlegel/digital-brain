import type { Metadata } from "next";

import { HelpLink } from "@/components/HelpLink";
import { ActionForm } from "@/components/action-form";
import { CreateDisclosure } from "@/components/create-disclosure";
import { RoleTag } from "@/components/role-tag";
import { PrivateBadge } from "@/components/private-badge";
import { ProjectFields } from "@/components/project-fields";
import { ProjectTile } from "@/components/shell/project-color";
import { Row, RowList } from "@/components/ui/rows";
import { listVisibleProjects } from "@/lib/access";
import { requirePageActor } from "@/lib/auth/session";
import { projectColorOf } from "@/lib/projects/colors";
import { projectIconOf } from "@/lib/projects/icons";

import { createProjectAction } from "./actions";

export const metadata: Metadata = { title: "Projekte" };

export default async function ProjectsPage({ searchParams }: { searchParams: Promise<{ neu?: string }> }) {
  const actor = await requirePageActor();
  // „+ Projekt“ in der Seitenleiste: Formular gleich offen.
  const openNew = Boolean((await searchParams).neu);
  const projects = await listVisibleProjects(actor);

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-2xl font-semibold">Projekte</h1>
        <HelpLink to="projekte" />
      </div>

      {projects.length === 0 ? (
        <p className="muted">Noch keine Projekte. Lege unten das erste an.</p>
      ) : (
        <RowList testId="project-list" className="max-w-4xl">
          {projects.map((v) => (
            <Row
              key={v.project.id}
              href={`/projekte/${v.project.slug}`}
              icon={<ProjectTile color={projectColorOf(v.project)} icon={projectIconOf(v.project)} name={v.project.name} letter size="lg" />}
              title={v.project.name}
              sub={
                <span className="flex flex-col gap-1">
                  {v.project.description && <span className="line-clamp-2">{v.project.description}</span>}
                  <span className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs">
                    {v.topics.length} {v.topics.length === 1 ? "Topic" : "Topics"}
                    <RoleTag role={v.role} compact testId="project-card-role" />
                  </span>
                </span>
              }
              aside={v.project.isPrivate ? <PrivateBadge /> : undefined}
            />
          ))}
        </RowList>
      )}

      <CreateDisclosure label="+ Projekt" defaultOpen={projects.length === 0 || openNew} testId="new-project">
        <h2 className="mb-3 font-semibold">Neues Projekt</h2>
        <ActionForm action={createProjectAction} submitLabel="Projekt anlegen">
          <ProjectFields idPrefix="new-project" kind="Projekt" />
          <label className="flex items-start gap-2 text-sm">
            <input type="checkbox" name="isPrivate" className="mt-1 h-5 w-5 sm:h-4 sm:w-4" data-testid="new-project-private" />
            <span>
              <span className="font-medium">Privates Projekt</span>
              <span className="block text-xs text-muted">
                Auch Admins sehen keine Inhalte — nur, dass es das Projekt gibt (Name, Eigentümer, Anlagedatum). Hineinschauen kann nur, wen du als Mitglied
                einträgst. Ein Admin kann ein privates Projekt trotzdem löschen.
              </span>
            </span>
          </label>
        </ActionForm>
      </CreateDisclosure>
    </div>
  );
}
