import type { Metadata } from "next";
import Link from "next/link";

import { HelpLink } from "@/components/HelpLink";
import { ActionForm } from "@/components/action-form";
import { CreateDisclosure } from "@/components/create-disclosure";
import { RoleTag } from "@/components/role-tag";
import { PrivateBadge } from "@/components/private-badge";
import { ProjectFields } from "@/components/project-fields";
import { listVisibleProjects } from "@/lib/access";
import { requirePageActor } from "@/lib/auth/session";

import { createProjectAction } from "./actions";

export const metadata: Metadata = { title: "Projekte" };

export default async function ProjectsPage() {
  const actor = await requirePageActor();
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
        <ul className="grid grid-cols-[repeat(auto-fill,minmax(min(18rem,100%),1fr))] gap-3" data-testid="project-list">
          {projects.map((v) => (
            <li key={v.project.id} className="card">
              <div className="flex flex-wrap items-center gap-2">
                <Link href={`/projekte/${v.project.slug}`} className="font-medium link">
                  {v.project.name}
                </Link>
                {v.project.isPrivate && <PrivateBadge />}
              </div>
              {v.project.description && <p className="muted mt-1 line-clamp-2">{v.project.description}</p>}
              <p className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted">
                {v.topics.length} {v.topics.length === 1 ? "Topic" : "Topics"}
                <RoleTag role={v.role} compact testId="project-card-role" />
              </p>
            </li>
          ))}
        </ul>
      )}

      <CreateDisclosure label="+ Projekt" defaultOpen={projects.length === 0} testId="new-project">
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
