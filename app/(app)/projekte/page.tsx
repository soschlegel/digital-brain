import type { Metadata } from "next";
import Link from "next/link";

import { HelpLink } from "@/components/HelpLink";
import { ActionForm } from "@/components/action-form";
import { MEMBER_ROLE_LABEL } from "@/components/labels";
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
              <Link href={`/projekte/${v.project.slug}`} className="font-medium link">
                {v.project.name}
              </Link>
              {v.project.description && <p className="muted mt-1 line-clamp-2">{v.project.description}</p>}
              <p className="mt-2 text-xs text-muted">
                {v.topics.length} {v.topics.length === 1 ? "Topic" : "Topics"}
                {v.role !== "NONE" ? ` · ${MEMBER_ROLE_LABEL[v.role]}` : " · nur einzelne Topics"}
              </p>
            </li>
          ))}
        </ul>
      )}

      <section className="card max-w-xl">
        <h2 className="mb-3 font-semibold">Neues Projekt</h2>
        <ActionForm action={createProjectAction} submitLabel="Projekt anlegen">
          <ProjectFields idPrefix="new-project" kind="Projekt" />
        </ActionForm>
      </section>
    </div>
  );
}
